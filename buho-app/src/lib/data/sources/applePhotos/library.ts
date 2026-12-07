import { sqliteRows, type SqliteReader } from '#lib/data/formats/sqlite.ts';
import { PHOTO_SCORES, type PhotoRow, type PhotoSubtype } from '#lib/types/photos.ts';
import { wallClock, wallClockDate } from '#lib/utils/wallClock.ts';

/**
 * Reading `Photos.sqlite`, the Core Data store behind an Apple Photos library.
 *
 * Apple documents none of it, and it changes with every major macOS: the
 * asset table was `ZGENERICASSET` until Photos 6 (macOS 11) and `ZASSET`
 * since, a face's links to its photo and its person were renamed in Photos 8
 * (macOS 13), and scores have moved between tables. osxphotos keeps one table
 * of names per version; this reads the file's own schema instead and asks for
 * a column only where it exists, so a version nobody has seen yet loses the
 * columns it renamed rather than the whole import.
 *
 * Every table and column name in the SQL below is one of the constants in
 * this file, checked against the schema first — nothing read from the file is
 * ever spliced into a query.
 */

/** Seconds from the Unix epoch to Core Data's, 2001-01-01T00:00:00Z. */
const CORE_DATA_EPOCH = 978_307_200;

/**
 * What `ZKINDSUBTYPE` means, where it means something we show. Each one is
 * the media-type album Photos files the asset under: Live Photos takes every
 * subtype 2 whatever `ZPLAYBACKSTYLE` says, and Screenshots leaves out the
 * pictures Photos only thinks look like one (`ZISDETECTEDSCREENSHOT`).
 */
const SUBTYPES: Record<number, PhotoSubtype> = {
    1: 'panorama',
    2: 'live',
    10: 'screenshot',
    101: 'slow-mo',
    102: 'time-lapse',
    103: 'screen-recording',
};

/** Photos marks "no location" with this value, not with NULL. */
const NO_COORDINATE = -180;

/**
 * The scores Photos keeps on the asset itself, which it leaves at 0 rather
 * than NULL when it has not scored a picture — most screenshots, and pictures
 * its models have not reached yet. Among values that are otherwise continuous,
 * an exact 0 is that marker, never a score; `ZPROMOTIONSCORE` can be 0 for a
 * whole library.
 */
const UNSCORED_AT_ZERO = new Set([
    'ZOVERALLAESTHETICSCORE',
    'ZCURATIONSCORE',
    'ZPROMOTIONSCORE',
    'ZHIGHLIGHTVISIBILITYSCORE',
]);
/** The others, which come in a row of their own, `ZCOMPUTEDASSETATTRIBUTES`. */
const COMPUTED_SCORES = PHOTO_SCORES.filter(({ column }) => !UNSCORED_AT_ZERO.has(column));

/**
 * `ZDETECTEDFACE.ZDETECTIONTYPE` of a cat's or a dog's face: Photos files the
 * faces of pets with people's since Photos 9 (macOS 14), and 1 is a person's.
 */
const ANIMAL_FACES = [3, 4];

/** The tables this reads, in every name they have gone by. */
const ASSET_TABLES = ['ZASSET', 'ZGENERICASSET'];
const ADDITIONAL = 'ZADDITIONALASSETATTRIBUTES';
const COMPUTED = 'ZCOMPUTEDASSETATTRIBUTES';
const FACE = 'ZDETECTEDFACE';
const PERSON = 'ZPERSON';

/** Table name (upper case) → its column names (upper case). */
type Schema = Map<string, Set<string>>;

function readSchema(db: SqliteReader): Schema {
    const schema: Schema = new Map();
    const wanted = [...ASSET_TABLES, ADDITIONAL, COMPUTED, FACE, PERSON];
    const present = sqliteRows<{ name: string }>(
        db,
        `SELECT name FROM sqlite_master WHERE type = 'table'`
    ).map((row) => String(row.name));
    for (const name of present) {
        if (!wanted.includes(name.toUpperCase())) continue;
        const columns = sqliteRows<{ name: string }>(db, `SELECT name FROM pragma_table_info(?)`, [
            name,
        ]).map((row) => String(row.name).toUpperCase());
        schema.set(name.toUpperCase(), new Set(columns));
    }
    return schema;
}

/** Thrown when the file is a SQLite database but not one Buho can read photos from. */
export class UnsupportedLibraryError extends Error {}

/**
 * The asset read, written for the columns this file actually has: each one is
 * taken from the first table that carries it, or read as NULL — the import
 * goes on without it.
 */
function buildAssetQuery(schema: Schema): string {
    const assetTable = ASSET_TABLES.find((name) => schema.has(name));
    if (!assetTable) {
        // Photos 4 and older (macOS 10.14) kept a different database
        // altogether, `photos.db`, with none of these tables.
        throw new UnsupportedLibraryError(
            'This Photos.sqlite has no asset table — the library is older than macOS 10.15 or not a Photos library.'
        );
    }
    const asset = schema.get(assetTable)!;
    if (!asset.has('ZUUID') || !asset.has('ZDATECREATED')) {
        throw new UnsupportedLibraryError(`${assetTable} has no ZUUID or ZDATECREATED column.`);
    }

    const additional = schema.get(ADDITIONAL);
    const computed = schema.get(COMPUTED);
    const joins: string[] = [];
    if (additional?.has('ZASSET')) {
        joins.push(`LEFT JOIN ${ADDITIONAL} aa ON aa.ZASSET = a.Z_PK`);
    } else if (additional && asset.has('ZADDITIONALATTRIBUTES')) {
        joins.push(`LEFT JOIN ${ADDITIONAL} aa ON aa.Z_PK = a.ZADDITIONALATTRIBUTES`);
    }
    const hasAdditional = joins.length > 0;
    const hasComputed = !!computed?.has('ZASSET');
    if (hasComputed) joins.push(`LEFT JOIN ${COMPUTED} c ON c.ZASSET = a.Z_PK`);

    const sources: Array<[string, Set<string> | undefined]> = [
        ['a', asset],
        ['aa', hasAdditional ? additional : undefined],
        ['c', hasComputed ? computed : undefined],
    ];

    /** `<alias>.<column>` in the first of these tables that has it, else NULL. */
    const anywhere = (column: string, order: string[] = ['a', 'aa', 'c']) => {
        for (const alias of order) {
            const columns = sources.find(([a]) => a === alias)?.[1];
            if (columns?.has(column)) return `${alias}.${column}`;
        }
        return 'NULL';
    };

    const select = [
        `a.Z_PK AS pk`,
        `a.ZUUID AS uuid`,
        `a.ZDATECREATED AS created`,
        `${anywhere('ZTIMEZONEOFFSET', ['aa', 'a'])} AS tz_offset`,
        `${anywhere('ZKIND', ['a'])} AS kind`,
        `${anywhere('ZKINDSUBTYPE', ['a'])} AS subtype`,
        `COALESCE(${anywhere('ZORIGINALFILENAME', ['aa'])}, ${anywhere('ZFILENAME', ['a'])}) AS filename`,
        `${anywhere('ZWIDTH', ['a'])} AS width`,
        `${anywhere('ZHEIGHT', ['a'])} AS height`,
        `${anywhere('ZLATITUDE', ['a'])} AS lat`,
        `${anywhere('ZLONGITUDE', ['a'])} AS lon`,
        `${anywhere('ZFAVORITE', ['a'])} AS favorite`,
        `${anywhere('ZHIDDEN', ['a'])} AS hidden`,
        `${anywhere('ZAVALANCHEUUID', ['a'])} AS burst`,
        `${anywhere('ZDEPTHTYPE', ['a'])} AS depth`,
        `${anywhere('ZCAMERACAPTUREDEVICE', ['aa', 'a'])} AS capture_device`,
        ...PHOTO_SCORES.map(({ id, column }) => `${anywhere(column)} AS score_${id}`),
    ];

    // In the trash, a frame of a burst that is not the one kept, or a copy in
    // a shared album — someone else's picture, or one of ours posted there:
    // Photos shows none of them in the library. Shared-album copies are not
    // visible either, but the publish date is what marks one (osxphotos goes
    // by it too), so it is checked in its own right.
    const where = ['a.ZDATECREATED IS NOT NULL'];
    if (asset.has('ZTRASHEDSTATE')) where.push('a.ZTRASHEDSTATE = 0');
    if (asset.has('ZVISIBILITYSTATE')) where.push('a.ZVISIBILITYSTATE = 0');
    if (asset.has('ZCLOUDBATCHPUBLISHDATE')) where.push('a.ZCLOUDBATCHPUBLISHDATE IS NULL');

    return `SELECT ${select.join(', ')} FROM ${assetTable} a ${joins.join(' ')} WHERE ${where.join(' AND ')}`;
}

interface FaceTally {
    faces: number;
    people: string[];
}

/**
 * People's faces per asset, and the names given to them.
 *
 * A face points at its photo through `ZASSETFORFACE` since Photos 8 and
 * `ZASSET` before it, and at its person through `ZPERSONFORFACE` or `ZPERSON`.
 * Faces Photos keeps only to train its model of a person point at no asset,
 * and so count for none.
 */
function readFaces(db: SqliteReader, schema: Schema): Map<number, FaceTally> {
    const tally = new Map<number, FaceTally>();
    const face = schema.get(FACE);
    if (!face) return tally;
    const toAsset = ['ZASSETFORFACE', 'ZASSET'].find((c) => face.has(c));
    if (!toAsset) return tally;

    const person = schema.get(PERSON);
    const toPerson = ['ZPERSONFORFACE', 'ZPERSON'].find((c) => face.has(c));
    const nameColumns = ['ZFULLNAME', 'ZDISPLAYNAME'].filter((c) => person?.has(c));
    const named = person && toPerson && nameColumns.length > 0;
    const name = named
        ? `COALESCE(${nameColumns.map((c) => `NULLIF(TRIM(p.${c}), '')`).join(', ')})`
        : 'NULL';
    const join = named ? `LEFT JOIN ${PERSON} p ON p.Z_PK = f.${toPerson}` : '';
    // A face the user hid ("this is not a face") is not counted, nor a pet's.
    const conditions: string[] = [];
    if (face.has('ZHIDDEN')) conditions.push('COALESCE(f.ZHIDDEN, 0) = 0');
    if (face.has('ZDETECTIONTYPE')) {
        conditions.push(`COALESCE(f.ZDETECTIONTYPE, 1) NOT IN (${ANIMAL_FACES.join(', ')})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = sqliteRows<{ asset: number | null; name: string | null }>(
        db,
        `SELECT f.${toAsset} AS asset, ${name} AS name FROM ${FACE} f ${join} ${where}`
    );
    for (const row of rows) {
        if (row.asset == null) continue;
        const asset = Number(row.asset);
        let entry = tally.get(asset);
        if (!entry) {
            entry = { faces: 0, people: [] };
            tally.set(asset, entry);
        }
        entry.faces += 1;
        if (row.name && !entry.people.includes(row.name)) entry.people.push(row.name);
    }
    return tally;
}

const numberOrNull = (value: unknown): number | null =>
    value == null || !Number.isFinite(Number(value)) ? null : Number(value);

/**
 * Every photo and video a library shows, with what Photos knows about it.
 *
 * @throws {UnsupportedLibraryError} If the file is not a Photos library Buho
 *   can read.
 */
export function readPhotosLibrary(db: SqliteReader, source = 'apple-photos'): PhotoRow[] {
    const schema = readSchema(db);
    const assets = sqliteRows<Record<string, unknown>>(db, buildAssetQuery(schema));
    const faces = readFaces(db, schema);

    const rows: PhotoRow[] = [];
    for (const asset of assets) {
        const created = numberOrNull(asset.created);
        if (created == null || asset.uuid == null) continue;
        const offsetSeconds = numberOrNull(asset.tz_offset);
        const offsetMinutes = offsetSeconds == null ? null : Math.round(offsetSeconds / 60);
        const instantMs = (created + CORE_DATA_EPOCH) * 1000;

        const lat = numberOrNull(asset.lat);
        const lon = numberOrNull(asset.lon);
        const located =
            lat != null && lon != null && lat !== NO_COORDINATE && lon !== NO_COORDINATE;

        const scores: PhotoRow['scores'] = {};
        for (const { id, column } of PHOTO_SCORES) {
            const value = numberOrNull(asset[`score_${id}`]);
            if (value == null || (value === 0 && UNSCORED_AT_ZERO.has(column))) continue;
            scores[id] = value;
        }
        // A computed row Photos made but never filled holds 0 in every score.
        const computed = COMPUTED_SCORES.filter(({ id }) => scores[id] != null);
        if (computed.length > 0 && computed.every(({ id }) => scores[id] === 0)) {
            for (const { id } of computed) delete scores[id];
        }

        const tally = faces.get(Number(asset.pk));
        rows.push({
            source,
            uuid: String(asset.uuid),
            timestamp: wallClock(instantMs, offsetMinutes ?? 0),
            date: wallClockDate(instantMs, offsetMinutes ?? 0),
            utcOffsetMinutes: offsetMinutes,
            kind: Number(asset.kind) === 1 ? 'video' : 'photo',
            subtype: SUBTYPES[Number(asset.subtype)] ?? null,
            filename: asset.filename == null ? null : String(asset.filename),
            width: numberOrNull(asset.width),
            height: numberOrNull(asset.height),
            lat: located ? lat : null,
            lon: located ? lon : null,
            favorite: Number(asset.favorite) === 1,
            hidden: Number(asset.hidden) === 1,
            selfie: Number(asset.capture_device) === 1,
            portrait: (numberOrNull(asset.depth) ?? 0) > 0,
            burst: asset.burst != null && String(asset.burst) !== '',
            faces: tally?.faces ?? 0,
            people: tally?.people ?? [],
            scores,
        });
    }
    return rows;
}
