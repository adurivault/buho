import { sqliteRows, type SqliteReader } from '#lib/data/formats/sqlite.ts';
import {
    FACE_ATTRIBUTES,
    PHOTO_SCORES,
    type PhotoFace,
    type PhotoLibrary,
    type PhotoRow,
    type PhotoSubtype,
} from '#lib/types/photos.ts';
import { wallClock, wallClockDate } from '#lib/utils/wallClock.ts';
import { decodeFaceprint } from './faceprint';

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
/** The original file's EXIF: the camera, the lens. */
const EXTENDED = 'ZEXTENDEDATTRIBUTES';
const FACE = 'ZDETECTEDFACE';
const PERSON = 'ZPERSON';
/** Each face's faceprint, in a table of its own. */
const FACEPRINT = 'ZDETECTEDFACEPRINT';

/** Table name (upper case) → its column names (upper case). */
type Schema = Map<string, Set<string>>;

function readSchema(db: SqliteReader): Schema {
    const schema: Schema = new Map();
    const wanted = [...ASSET_TABLES, ADDITIONAL, COMPUTED, EXTENDED, FACE, PERSON, FACEPRINT];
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

/** The asset table under the name this version gives it. */
function assetTableOf(schema: Schema): string {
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
    return assetTable;
}

/**
 * The asset read, written for the columns this file actually has: each one is
 * taken from the first table that carries it, or read as NULL — the import
 * goes on without it.
 */
function buildAssetQuery(schema: Schema): string {
    const assetTable = assetTableOf(schema);
    const asset = schema.get(assetTable)!;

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
    const extended = schema.get(EXTENDED);
    const hasExtended = !!extended?.has('ZASSET');
    if (hasExtended) joins.push(`LEFT JOIN ${EXTENDED} e ON e.ZASSET = a.Z_PK`);

    const sources: Array<[string, Set<string> | undefined]> = [
        ['a', asset],
        ['aa', hasAdditional ? additional : undefined],
        ['c', hasComputed ? computed : undefined],
        ['e', hasExtended ? extended : undefined],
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
        `${anywhere('ZAVALANCHEUUID', ['a'])} AS burst`,
        `${anywhere('ZDEPTHTYPE', ['a'])} AS depth`,
        `${anywhere('ZCAMERACAPTUREDEVICE', ['aa', 'a'])} AS capture_device`,
        `${anywhere('ZORIENTATION', ['a'])} AS orientation`,
        // Photos 5 says it in a flag; later ones in a state, 0 when untouched.
        asset.has('ZHASADJUSTMENTS')
            ? 'a.ZHASADJUSTMENTS AS edited'
            : `${anywhere('ZADJUSTMENTSSTATE', ['a'])} AS edited`,
        `${anywhere('ZDURATION', ['a'])} AS duration`,
        `${anywhere('ZCAMERAMAKE', ['e'])} AS camera_make`,
        `${anywhere('ZCAMERAMODEL', ['e'])} AS camera_model`,
        `${anywhere('ZLENSMODEL', ['e'])} AS lens`,
        `${anywhere('ZIMPORTEDBYBUNDLEIDENTIFIER', ['aa'])} AS imported_app`,
        `${anywhere('ZIMPORTEDBYDISPLAYNAME', ['aa'])} AS imported_name`,
        `${anywhere('ZIMPORTEDBY', ['aa'])} AS imported_by`,
        `${anywhere('ZVIEWCOUNT', ['aa', 'a'])} AS views`,
        `${anywhere('ZPLAYCOUNT', ['aa', 'a'])} AS plays`,
        `${anywhere('ZSHARECOUNT', ['aa', 'a'])} AS shares`,
        ...PHOTO_SCORES.map(({ id, column }) => `${anywhere(column)} AS score_${id}`),
    ];

    // In the trash, a frame of a burst that is not the one kept, or a copy in
    // a shared album — someone else's picture, or one of ours posted there:
    // Photos shows none of them in the library. Shared-album copies are not
    // visible either, but the publish date is what marks one (osxphotos goes
    // by it too), so it is checked in its own right. Nor is anything the user
    // put in the Hidden album: hiding it is a choice not to see it, and it
    // never reaches Buho's tables.
    const where = ['a.ZDATECREATED IS NOT NULL'];
    if (asset.has('ZTRASHEDSTATE')) where.push('a.ZTRASHEDSTATE = 0');
    if (asset.has('ZHIDDEN')) where.push('COALESCE(a.ZHIDDEN, 0) = 0');
    if (asset.has('ZVISIBILITYSTATE')) where.push('a.ZVISIBILITYSTATE = 0');
    if (asset.has('ZCLOUDBATCHPUBLISHDATE')) where.push('a.ZCLOUDBATCHPUBLISHDATE IS NULL');

    return `SELECT ${select.join(', ')} FROM ${assetTable} a ${joins.join(' ')} WHERE ${where.join(' AND ')}`;
}

/**
 * How many frames each burst shot, the ones Photos keeps out of sight
 * included — the kept frame only stands for them in the library.
 */
function readBurstFrames(db: SqliteReader, schema: Schema): Map<string, number> {
    const assetTable = assetTableOf(schema);
    const asset = schema.get(assetTable)!;
    const frames = new Map<string, number>();
    if (!asset.has('ZAVALANCHEUUID')) return frames;
    const trash = asset.has('ZTRASHEDSTATE') ? 'AND ZTRASHEDSTATE = 0' : '';
    const rows = sqliteRows<{ burst: string; frames: number }>(
        db,
        `SELECT ZAVALANCHEUUID AS burst, COUNT(*) AS frames FROM ${assetTable}
         WHERE ZAVALANCHEUUID IS NOT NULL AND ZAVALANCHEUUID <> '' ${trash}
         GROUP BY ZAVALANCHEUUID`
    );
    for (const row of rows) frames.set(String(row.burst), Number(row.frames));
    return frames;
}

/** A face as read, before its photo is known to be one the library shows. */
interface FaceRead {
    assetPk: number;
    face: Omit<PhotoFace, 'source' | 'asset'>;
}

/**
 * People's faces, with the person Photos grouped each under, where the face
 * sits in its photo, and what Photos guessed about it.
 *
 * A face points at its photo through `ZASSETFORFACE` since Photos 8 and
 * `ZASSET` before it, and at its person through `ZPERSONFORFACE` or `ZPERSON`.
 * Faces Photos keeps only to train its model of a person point at no asset,
 * and are left out.
 */
function readFaces(db: SqliteReader, schema: Schema): FaceRead[] {
    const face = schema.get(FACE);
    if (!face) return [];
    const toAsset = ['ZASSETFORFACE', 'ZASSET'].find((c) => face.has(c));
    if (!toAsset) return [];

    const person = schema.get(PERSON);
    const toPerson = person ? ['ZPERSONFORFACE', 'ZPERSON'].find((c) => face.has(c)) : undefined;
    const p = (column: string) => (toPerson && person?.has(column) ? `p.${column}` : 'NULL');
    const f = (column: string) => (face.has(column) ? `f.${column}` : 'NULL');
    const nameColumns = ['ZFULLNAME', 'ZDISPLAYNAME'].filter((c) => toPerson && person?.has(c));
    const name = nameColumns.length
        ? `COALESCE(${nameColumns.map((c) => `NULLIF(TRIM(p.${c}), '')`).join(', ')})`
        : 'NULL';
    const join = toPerson ? `LEFT JOIN ${PERSON} p ON p.Z_PK = f.${toPerson}` : '';

    // A face the user hid ("this is not a face") is not counted, nor a pet's.
    const conditions = [`f.${toAsset} IS NOT NULL`];
    if (face.has('ZHIDDEN')) conditions.push('COALESCE(f.ZHIDDEN, 0) = 0');
    if (face.has('ZDETECTIONTYPE')) {
        conditions.push(`COALESCE(f.ZDETECTIONTYPE, 1) NOT IN (${ANIMAL_FACES.join(', ')})`);
    }

    const select = [
        `f.Z_PK AS pk`,
        `${f('ZUUID')} AS uuid`,
        `f.${toAsset} AS asset`,
        toPerson ? `f.${toPerson} AS person_pk` : 'NULL AS person_pk',
        `${p('ZPERSONUUID')} AS person_uuid`,
        `${name} AS name`,
        `${p('ZKEYFACE')} AS key_face`,
        `${f('ZCENTERX')} AS center_x`,
        `${f('ZCENTERY')} AS center_y`,
        `${f('ZSIZE')} AS size`,
        `${f('ZROLL')} AS roll`,
        `${f('ZPOSEYAW')} AS yaw`,
        `${f('ZQUALITY')} AS quality`,
        `${f('ZBLURSCORE')} AS blur`,
        ...FACE_ATTRIBUTES.map(({ id, column }) => `${f(column)} AS attr_${id}`),
    ];
    const rows = sqliteRows<Record<string, unknown>>(
        db,
        `SELECT ${select.join(', ')} FROM ${FACE} f ${join} WHERE ${conditions.join(' AND ')}`
    );
    const prints = readFaceprints(db, schema);

    return rows.map((row) => {
        // A face Photos never analysed holds 0 in every code: no guess at all,
        // not even its flags.
        const attributes: PhotoFace['attributes'] = {};
        const analysed = FACE_ATTRIBUTES.some(
            (a) => !('flag' in a) && (numberOrNull(row[`attr_${a.id}`]) ?? 0) > 0
        );
        for (const attribute of FACE_ATTRIBUTES) {
            if (!analysed) break;
            const code = numberOrNull(row[`attr_${attribute.id}`]);
            if (code == null || (code === 0 && !('flag' in attribute))) continue;
            attributes[attribute.id] = code;
        }
        const personPk = numberOrNull(row.person_pk);
        const face: FaceRead['face'] = {
            uuid: row.uuid == null ? `face-${row.pk}` : String(row.uuid),
            personKey:
                row.person_uuid != null
                    ? String(row.person_uuid)
                    : personPk == null
                      ? null
                      : `person-${personPk}`,
            person: row.name == null ? null : String(row.name),
            keyFace: row.key_face != null && Number(row.key_face) === Number(row.pk),
            centerX: numberOrNull(row.center_x),
            centerY: numberOrNull(row.center_y),
            size: numberOrNull(row.size),
            roll: numberOrNull(row.roll),
            yaw: numberOrNull(row.yaw),
            // Photos writes -1 where it did not measure the capture.
            quality: numberOrNull(row.quality) === -1 ? null : numberOrNull(row.quality),
            blur: numberOrNull(row.blur),
            print: prints.get(Number(row.pk)) ?? null,
            attributes,
        };
        return { assetPk: Number(row.asset), face };
    });
}

/** Each face's faceprint, by the face's row, where one can be read. */
function readFaceprints(db: SqliteReader, schema: Schema): Map<number, Float32Array> {
    const prints = new Map<number, Float32Array>();
    const table = schema.get(FACEPRINT);
    if (!table?.has('ZFACE') || !table.has('ZDATA')) return prints;
    const rows = sqliteRows<{ face: number; data: unknown }>(
        db,
        `SELECT ZFACE AS face, ZDATA AS data FROM ${FACEPRINT}
         WHERE ZFACE IS NOT NULL AND ZDATA IS NOT NULL`
    );
    for (const row of rows) {
        if (!(row.data instanceof Uint8Array) || prints.has(Number(row.face))) continue;
        const vector = decodeFaceprint(row.data);
        if (vector) prints.set(Number(row.face), vector);
    }
    return prints;
}

const numberOrNull = (value: unknown): number | null =>
    value == null || !Number.isFinite(Number(value)) ? null : Number(value);

/**
 * Text as shown, without the direction marks and odd spaces Photos keeps in
 * some app names ("\u200eWhatsApp", "Google\u00a0Photos").
 */
const textOrNull = (value: unknown): string | null => {
    if (value == null) return null;
    const text = String(value)
        .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
        .replace(/[\u00a0\u202f]/g, ' ')
        .trim();
    return text === '' ? null : text;
};

/**
 * Every photo and video a library shows, with what Photos knows about it, and
 * the faces in them.
 *
 * @throws {UnsupportedLibraryError} If the file is not a Photos library Buho
 *   can read.
 */
export function readPhotosLibrary(db: SqliteReader, source = 'apple-photos'): PhotoLibrary {
    const schema = readSchema(db);
    const assets = sqliteRows<Record<string, unknown>>(db, buildAssetQuery(schema));
    const bursts = readBurstFrames(db, schema);
    const facesRead = readFaces(db, schema);

    const facesByAsset = new Map<number, FaceRead['face'][]>();
    for (const { assetPk, face } of facesRead) {
        const list = facesByAsset.get(assetPk);
        if (list) list.push(face);
        else facesByAsset.set(assetPk, [face]);
    }

    const photos: PhotoRow[] = [];
    const faces: PhotoFace[] = [];
    for (const asset of assets) {
        const created = numberOrNull(asset.created);
        if (created == null || asset.uuid == null) continue;
        const uuid = String(asset.uuid);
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

        const people: string[] = [];
        const own = facesByAsset.get(Number(asset.pk)) ?? [];
        for (const face of own) {
            faces.push({ source, asset: uuid, ...face });
            if (face.person && !people.includes(face.person)) people.push(face.person);
        }

        const burstId = textOrNull(asset.burst);
        const kind = Number(asset.kind) === 1 ? 'video' : 'photo';
        photos.push({
            source,
            uuid,
            timestamp: wallClock(instantMs, offsetMinutes ?? 0),
            date: wallClockDate(instantMs, offsetMinutes ?? 0),
            utcOffsetMinutes: offsetMinutes,
            kind,
            subtype: SUBTYPES[Number(asset.subtype)] ?? null,
            filename: textOrNull(asset.filename),
            width: numberOrNull(asset.width),
            height: numberOrNull(asset.height),
            lat: located ? lat : null,
            lon: located ? lon : null,
            favorite: Number(asset.favorite) === 1,
            selfie: Number(asset.capture_device) === 1,
            portrait: (numberOrNull(asset.depth) ?? 0) > 0,
            burst: burstId != null,
            burstFrames: burstId == null ? null : (bursts.get(burstId) ?? 1),
            orientation: numberOrNull(asset.orientation),
            edited: (numberOrNull(asset.edited) ?? 0) > 0,
            durationSeconds: kind === 'video' ? numberOrNull(asset.duration) : null,
            cameraMake: textOrNull(asset.camera_make),
            cameraModel: textOrNull(asset.camera_model),
            lens: textOrNull(asset.lens),
            importedByApp: textOrNull(asset.imported_app),
            importedByName: textOrNull(asset.imported_name),
            importedBy: numberOrNull(asset.imported_by),
            views: numberOrNull(asset.views),
            plays: numberOrNull(asset.plays),
            shares: numberOrNull(asset.shares),
            faces: own.length,
            people,
            scores,
        });
    }
    return { photos, faces };
}
