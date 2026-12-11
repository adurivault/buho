import { query, validateIdentifier } from '#lib/data/db/index.ts';
import {
    FACE_ATTRIBUTES,
    PHOTO_SCORES,
    type FaceAttributeId,
    type PhotoScoreId,
} from '#lib/types/photos.ts';
import { openedBucket } from '#lib/photos/scores.ts';
import type { ConnectablePoint } from './behaviorQueries';
import type { SqlNumber, SqlText } from './common';

/**
 * Reads of `photos` and `photo_faces`, for the explorer, the scores page and
 * the guide.
 *
 * Score and attribute columns are only ever spliced in from the whitelists in
 * `types/photos.ts`, each checked by `validateIdentifier` on the way.
 */

const num = (value: SqlNumber | undefined): number | null => (value == null ? null : Number(value));

/** A score's column, for an id the caller may have taken from a select. */
function scoreColumn(id: PhotoScoreId): string {
    if (!PHOTO_SCORES.some((score) => score.id === id)) throw new Error(`Unknown score "${id}"`);
    const column = `score_${id}`;
    validateIdentifier(column, 'column');
    return column;
}

function attributeColumn(id: FaceAttributeId): string {
    if (!FACE_ATTRIBUTES.some((a) => a.id === id)) throw new Error(`Unknown attribute "${id}"`);
    const column = `attr_${id}`;
    validateIdentifier(column, 'column');
    return column;
}

/** `photo_faces` only exists once a library with faces was dropped. */
async function hasFaces(): Promise<boolean> {
    const rows = await query<{ n: SqlNumber }>(
        `SELECT COUNT(*) AS n FROM duckdb_tables() WHERE table_name = 'photo_faces'`
    );
    return Number(rows[0]?.n ?? 0) > 0;
}

/** What kind of shot a row is, in the words the explorer's pie uses. */
const KIND_SQL = `CASE
    WHEN subtype = 'screenshot' THEN 'Screenshot'
    WHEN subtype = 'screen-recording' THEN 'Screen recording'
    WHEN subtype = 'live' THEN 'Live Photo'
    WHEN subtype = 'panorama' THEN 'Panorama'
    WHEN kind = 'video' THEN 'Video'
    ELSE 'Photo' END`;

/** The app that put a picture in the library, as Photos named it then. */
/**
 * The apps a library names most, by bundle id, in the UI's own words: their
 * display names are in the language of the device that imported them, and
 * the system's say nothing (`SpringBoard` is the screenshot).
 */
export const KNOWN_IMPORTERS: Record<string, string> = {
    'com.apple.camera': 'Camera',
    'com.apple.camera.CameraMessagesApp': 'Camera',
    'com.apple.springboard': 'Screenshot',
    'com.apple.screenshotservicesservice': 'Screenshot',
    'com.apple.replayd': 'Screen recording',
    'com.apple.sharingd': 'AirDrop',
    'com.apple.mobileslideshow': 'Photos',
    'com.apple.Photos': 'Photos',
    'com.apple.MobileSMS': 'Messages',
    'com.apple.mobilesafari': 'Safari',
    'com.apple.mobilemail': 'Mail',
    'net.whatsapp.WhatsApp': 'WhatsApp',
};

const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * Who put a picture in the library: the app, by bundle id or by the name
 * Photos recorded; for older pictures, which carry neither, what the shot
 * itself says, then Photos' import code — 1 and 2 are the Camera, 3 and 6
 * another app saving a picture, on the libraries looked at so far.
 */
export function originSql(alias = ''): string {
    const column = (name: string) => `${alias}${name}`;
    return `COALESCE(
        CASE ${column('imported_by_app')}
            ${Object.entries(KNOWN_IMPORTERS)
                .map(([bundle, name]) => `WHEN ${quote(bundle)} THEN ${quote(name)}`)
                .join(' ')}
        END,
        NULLIF(TRIM(${column('imported_by_name')}), ''),
        CASE ${column('subtype')}
            WHEN 'screenshot' THEN 'Screenshot'
            WHEN 'screen-recording' THEN 'Screen recording'
        END,
        CASE ${column('imported_by')}
            WHEN 1 THEN 'Camera' WHEN 2 THEN 'Camera'
            WHEN 3 THEN 'Another app' WHEN 6 THEN 'Another app'
        END,
        'Unknown')`;
}

const ORIGIN_SQL = originSql();

/** People's names travel as one string: lists come back as Arrow vectors. */
const SEPARATOR = '\u001f';

// --- Explorer -----------------------------------------------------------------

export interface PhotoBasePoint extends ConnectablePoint {
    uuid: string;
    fKind: string;
    fOrigin: string;
    fCamera: string;
    dow: string;
    year: string;
    people: string[];
    /** Every person Photos grouped a face of it under, named or not. */
    personKeys: string[];
    /** How often Photos counted it opened; NaN where it keeps no count. */
    views: number;
    /** That count, in the pie's slices. */
    fOpened: string;
    /** Every score, in `PHOTO_SCORES` order; NaN where Photos gave none. */
    scores: Float64Array;
}

export async function getPhotoBasePoints(): Promise<PhotoBasePoint[]> {
    // The faces' people, one list per photo, when there are faces at all.
    const faces = (await hasFaces())
        ? `LEFT JOIN (
               SELECT source, asset, list(DISTINCT person_key) AS keys
               FROM photo_faces WHERE person_key IS NOT NULL
               GROUP BY source, asset
           ) f ON f.source = p.source AND f.asset = p.uuid`
        : '';
    const rows = await query<{
        uuid: string;
        x: SqlNumber;
        y: SqlNumber;
        taken: SqlText;
        filename: SqlText;
        fKind: string;
        fOrigin: string;
        fCamera: string;
        dow: string;
        year: string;
        people: SqlText;
        personKeys: SqlText;
        views: SqlNumber;
        favorite: boolean | null;
        [score: string]: unknown;
    }>(`
        SELECT
            p.uuid,
            CAST(epoch(date) * 1000 AS BIGINT) AS x,
            CAST(hour(timestamp) + minute(timestamp) / 60.0 + second(timestamp) / 3600.0 AS DOUBLE) AS y,
            CAST(timestamp AS VARCHAR) AS taken,
            filename,
            ${KIND_SQL} AS fKind,
            ${ORIGIN_SQL} AS fOrigin,
            COALESCE(NULLIF(TRIM(camera_model), ''), 'Unknown') AS fCamera,
            CAST(DAYOFWEEK(timestamp) AS VARCHAR) AS dow,
            CAST(YEAR(timestamp) AS VARCHAR) AS year,
            array_to_string(people, '${SEPARATOR}') AS people,
            ${faces ? `array_to_string(f.keys, '${SEPARATOR}')` : 'NULL'} AS personKeys,
            views,
            ${PHOTO_SCORES.map(({ id }, i) => `${scoreColumn(id)} AS s${i}`).join(', ')},
            favorite
        FROM photos p ${faces}
        WHERE timestamp IS NOT NULL
        ORDER BY x, timestamp
    `);
    return rows.map((row) => {
        const people = row.people ? row.people.split(SEPARATOR) : [];
        return {
            uuid: row.uuid,
            x: Number(row.x),
            y: Number(row.y),
            matched: true,
            fKind: row.fKind,
            fOrigin: row.fOrigin,
            fCamera: row.fCamera,
            dow: row.dow,
            year: row.year,
            people,
            personKeys: row.personKeys ? row.personKeys.split(SEPARATOR) : [],
            views: row.views == null ? NaN : Number(row.views),
            fOpened: openedBucket(row.views == null ? NaN : Number(row.views)),
            scores: Float64Array.from(PHOTO_SCORES, (_, i) => {
                const value = row[`s${i}`];
                return value == null ? NaN : Number(value);
            }),
            metadata: {
                uuid: row.uuid,
                taken: row.taken,
                filename: row.filename,
                kind: row.fKind,
                people,
                favorite: !!row.favorite,
            },
        };
    });
}

export async function getPhotoTimeDomain(): Promise<[number, number] | null> {
    const [row] = await query<{ lo: SqlNumber; hi: SqlNumber }>(`
        SELECT CAST(epoch(MIN(date)) * 1000 AS BIGINT) AS lo,
               CAST(epoch(MAX(date)) * 1000 AS BIGINT) AS hi
        FROM photos
    `);
    if (!row || row.lo == null || row.hi == null) return null;
    return [Number(row.lo), Number(row.hi)];
}

/** Where a person's face is, to crop it out of a preview. */
export interface FaceSpot {
    asset: string;
    centerX: number;
    centerY: number;
    size: number;
}

export interface PersonSummary {
    personKey: string;
    /** Null for someone Photos grouped faces of and nobody named. */
    name: string | null;
    faces: number;
    /** The face to show for them: Photos' own pick, or their largest. */
    face: FaceSpot | null;
}

/**
 * How many faces someone nobody named needs to be listed: Photos makes a
 * "person" of every lone face it can't place — thousands of them in a real
 * library — and it is the ones it has seen again that are worth showing.
 */
export const UNNAMED_MIN_FACES = 5;

/** The people in the library — named, or met often enough — with the face to show for each. */
export async function getPeople(minFaces = UNNAMED_MIN_FACES): Promise<PersonSummary[]> {
    if (!(await hasFaces())) return [];
    const rows = await query<{
        personKey: string;
        name: SqlText;
        faces: SqlNumber;
        asset: SqlText;
        centerX: SqlNumber;
        centerY: SqlNumber;
        size: SqlNumber;
    }>(
        `WITH grouped AS (
            SELECT * FROM photo_faces WHERE person_key IS NOT NULL
         ),
         avatar AS (
            SELECT person_key, asset, center_x, center_y, size
            FROM grouped
            WHERE center_x IS NOT NULL AND size > 0
            QUALIFY ROW_NUMBER() OVER (
                PARTITION BY person_key ORDER BY key_face DESC, size DESC
            ) = 1
         )
         SELECT g.person_key AS personKey, ANY_VALUE(g.person) AS name,
                CAST(COUNT(*) AS DOUBLE) AS faces,
                ANY_VALUE(a.asset) AS asset, ANY_VALUE(a.center_x) AS centerX,
                ANY_VALUE(a.center_y) AS centerY, ANY_VALUE(a.size) AS size
         FROM grouped g LEFT JOIN avatar a USING (person_key)
         GROUP BY g.person_key
         HAVING ANY_VALUE(g.person) IS NOT NULL OR COUNT(*) >= ?
         ORDER BY faces DESC, personKey`,
        [Math.max(1, Math.floor(minFaces))]
    );
    return rows.map((row) => ({
        personKey: row.personKey,
        name: row.name,
        faces: Number(row.faces),
        face:
            row.asset && row.centerX != null && row.centerY != null && row.size != null
                ? {
                      asset: row.asset,
                      centerX: Number(row.centerX),
                      centerY: Number(row.centerY),
                      size: Number(row.size),
                  }
                : null,
    }));
}

// --- Scores -------------------------------------------------------------------

/** How many pictures carry each score: the ones at 0 are not computed here. */
export async function getScoreCounts(): Promise<Partial<Record<PhotoScoreId, number>>> {
    const columns = PHOTO_SCORES.map(({ id }) => scoreColumn(id));
    const [row] = await query<Record<string, SqlNumber>>(
        `SELECT ${columns.map((c, i) => `CAST(COUNT(${c}) AS DOUBLE) AS n${i}`).join(', ')} FROM photos`
    );
    const counts: Partial<Record<PhotoScoreId, number>> = {};
    PHOTO_SCORES.forEach(({ id }, i) => {
        const n = Number(row?.[`n${i}`] ?? 0);
        if (n > 0) counts[id] = n;
    });
    return counts;
}

export interface FieldPoint {
    uuid: string;
    taken: string;
    x: number;
    y: number;
}

/** Every picture that has both scores, with them: what the field lays out. */
export async function getScoreField(x: PhotoScoreId, y: PhotoScoreId): Promise<FieldPoint[]> {
    const cx = scoreColumn(x);
    const cy = scoreColumn(y);
    const rows = await query<{ uuid: string; taken: string; x: SqlNumber; y: SqlNumber }>(
        `SELECT uuid, CAST(timestamp AS VARCHAR) AS taken, ${cx} AS x, ${cy} AS y
         FROM photos WHERE ${cx} IS NOT NULL AND ${cy} IS NOT NULL
         ORDER BY timestamp`
    );
    return rows.map((row) => ({
        uuid: row.uuid,
        taken: row.taken,
        x: Number(row.x),
        y: Number(row.y),
    }));
}

export interface PhotoDetail {
    uuid: string;
    taken: string;
    filename: string | null;
    kind: string;
    width: number | null;
    height: number | null;
    cameraModel: string | null;
    lens: string | null;
    origin: string;
    favorite: boolean;
    edited: boolean;
    people: string[];
    scores: Partial<Record<PhotoScoreId, number>>;
    /** Share of the library's pictures scoring below this one, by score. */
    below: Partial<Record<PhotoScoreId, number>>;
}

/** One picture, with where it stands on every score. */
export async function getPhotoDetail(uuid: string): Promise<PhotoDetail | null> {
    const ids = PHOTO_SCORES.map(({ id }) => id);
    const columns = ids.map(scoreColumn);
    const [row] = await query<Record<string, unknown>>(
        `WITH me AS (SELECT * FROM photos WHERE uuid = ? LIMIT 1)
         SELECT me.uuid, CAST(me.timestamp AS VARCHAR) AS taken, me.filename,
                ${KIND_SQL.replace(/\b(subtype|kind)\b/g, 'me.$1')} AS kind,
                me.width, me.height, me.camera_model, me.lens,
                ${originSql('me.')} AS origin,
                me.favorite, me.edited,
                array_to_string(me.people, '${SEPARATOR}') AS people,
                ${columns.map((c, i) => `me.${c} AS v${i}`).join(', ')},
                ${columns
                    .map(
                        (c, i) => `CASE WHEN me.${c} IS NULL THEN NULL ELSE
                            (SELECT AVG(CASE WHEN p.${c} < me.${c} THEN 1.0 ELSE 0.0 END)
                             FROM photos p WHERE p.${c} IS NOT NULL) END AS b${i}`
                    )
                    .join(', ')}
         FROM me`,
        [uuid]
    );
    if (!row) return null;
    const scores: PhotoDetail['scores'] = {};
    const below: PhotoDetail['below'] = {};
    ids.forEach((id, i) => {
        const value = row[`v${i}`];
        if (value == null) return;
        scores[id] = Number(value);
        below[id] = Number(row[`b${i}`] ?? 0);
    });
    const text = (value: unknown) => (value == null ? null : String(value));
    return {
        uuid: String(row.uuid),
        taken: String(row.taken),
        filename: text(row.filename),
        kind: String(row.kind),
        width: num(row.width as SqlNumber),
        height: num(row.height as SqlNumber),
        cameraModel: text(row.cameraModel),
        lens: text(row.lens),
        origin: String(row.origin),
        favorite: !!row.favorite,
        edited: !!row.edited,
        people: row.people ? String(row.people).split(SEPARATOR) : [],
        scores,
        below,
    };
}

// --- Guide --------------------------------------------------------------------

export interface LibraryFacts {
    photos: number;
    videos: number;
    screenshots: number;
    favorites: number;
    edited: number;
    selfies: number;
    bursts: number;
    burstFrames: number;
    firstDay: string | null;
    lastDay: string | null;
    withViews: number;
}

export async function getLibraryFacts(): Promise<LibraryFacts> {
    const [row] = await query<Record<string, SqlNumber | SqlText>>(`
        SELECT
            CAST(COUNT(*) FILTER (WHERE kind = 'photo') AS DOUBLE) AS photos,
            CAST(COUNT(*) FILTER (WHERE kind = 'video') AS DOUBLE) AS videos,
            CAST(COUNT(*) FILTER (WHERE subtype = 'screenshot') AS DOUBLE) AS screenshots,
            CAST(COUNT(*) FILTER (WHERE favorite) AS DOUBLE) AS favorites,
            CAST(COUNT(*) FILTER (WHERE edited) AS DOUBLE) AS edited,
            CAST(COUNT(*) FILTER (WHERE selfie) AS DOUBLE) AS selfies,
            CAST(COUNT(*) FILTER (WHERE burst) AS DOUBLE) AS bursts,
            CAST(COALESCE(SUM(burst_frames), 0) AS DOUBLE) AS burst_frames,
            CAST(MIN(date) AS VARCHAR) AS first_day,
            CAST(MAX(date) AS VARCHAR) AS last_day,
            CAST(COUNT(*) FILTER (WHERE views > 0) AS DOUBLE) AS with_views
        FROM photos
    `);
    const n = (key: string) => Number(row?.[key] ?? 0);
    return {
        photos: n('photos'),
        videos: n('videos'),
        screenshots: n('screenshots'),
        favorites: n('favorites'),
        edited: n('edited'),
        selfies: n('selfies'),
        bursts: n('bursts'),
        burstFrames: n('burstFrames'),
        firstDay: (row?.firstDay as SqlText) ?? null,
        lastDay: (row?.lastDay as SqlText) ?? null,
        withViews: n('withViews'),
    };
}

export interface GuessTally {
    personKey: string;
    name: string | null;
    faces: number;
    /** Faces per code Photos stored, code as text ("1", "2"…). */
    codes: Map<string, number>;
}

/**
 * What Photos guessed about each person, face by face: one attribute's codes,
 * tallied per person, for the people with the most faces — named or not.
 */
export async function getFaceGuesses(
    attribute: FaceAttributeId,
    people = 16,
    minFaces = UNNAMED_MIN_FACES
): Promise<GuessTally[]> {
    if (!(await hasFaces())) return [];
    const column = attributeColumn(attribute);
    const rows = await query<{ personKey: string; name: SqlText; code: SqlNumber; n: SqlNumber }>(
        `WITH top AS (
            SELECT person_key FROM photo_faces
            WHERE person_key IS NOT NULL AND ${column} IS NOT NULL
            GROUP BY person_key
            HAVING ANY_VALUE(person) IS NOT NULL OR COUNT(*) >= ?
            ORDER BY COUNT(*) DESC, person_key LIMIT ?
         )
         SELECT f.person_key AS personKey, ANY_VALUE(f.person) AS name, f.${column} AS code,
                CAST(COUNT(*) AS DOUBLE) AS n
         FROM photo_faces f JOIN top USING (person_key)
         WHERE f.${column} IS NOT NULL
         GROUP BY f.person_key, f.${column}`,
        [Math.max(1, Math.floor(minFaces)), Math.max(1, Math.floor(people))]
    );
    const byPerson = new Map<string, GuessTally>();
    for (const row of rows) {
        let tally = byPerson.get(row.personKey);
        if (!tally) {
            tally = { personKey: row.personKey, name: row.name, faces: 0, codes: new Map() };
            byPerson.set(row.personKey, tally);
        }
        const n = Number(row.n);
        tally.codes.set(String(row.code), n);
        tally.faces += n;
    }
    return [...byPerson.values()].sort((a, b) => b.faces - a.faces);
}

/** Which of Photos' guesses this library actually carries. */
export async function getGuessedAttributes(): Promise<FaceAttributeId[]> {
    if (!(await hasFaces())) return [];
    const columns = FACE_ATTRIBUTES.map(({ id }) => attributeColumn(id));
    const [row] = await query<Record<string, SqlNumber>>(
        `SELECT ${columns.map((c, i) => `CAST(COUNT(${c}) AS DOUBLE) AS a${i}`).join(', ')} FROM photo_faces`
    );
    return FACE_ATTRIBUTES.filter((_, i) => Number(row?.[`a${i}`] ?? 0) > 0).map(({ id }) => id);
}

export interface GuessPoint {
    date: string;
    code: number;
    /** The photo the face is in, and where, to show it. */
    asset: string;
    face: FaceSpot | null;
}

/** One person's guessed codes for an attribute, photo by photo, in time. */
export async function getGuessesOverTime(
    personKey: string,
    attribute: FaceAttributeId
): Promise<GuessPoint[]> {
    if (!(await hasFaces())) return [];
    const column = attributeColumn(attribute);
    const rows = await query<{
        date: string;
        code: SqlNumber;
        asset: string;
        centerX: SqlNumber;
        centerY: SqlNumber;
        size: SqlNumber;
    }>(
        `SELECT CAST(p.date AS VARCHAR) AS date, f.${column} AS code, f.asset,
                f.center_x AS centerX, f.center_y AS centerY, f.size
         FROM photo_faces f JOIN photos p ON p.source = f.source AND p.uuid = f.asset
         WHERE f.person_key = ? AND f.${column} IS NOT NULL
         ORDER BY p.timestamp`,
        [personKey]
    );
    return rows.map((row) => ({
        date: row.date,
        code: Number(row.code),
        asset: row.asset,
        face:
            row.centerX != null && row.centerY != null && Number(row.size) > 0
                ? {
                      asset: row.asset,
                      centerX: Number(row.centerX),
                      centerY: Number(row.centerY),
                      size: Number(row.size),
                  }
                : null,
    }));
}

// --- Faces --------------------------------------------------------------------

/**
 * Whose faces the faces page runs through: a person Photos grouped faces
 * under, every face it never met again — a person of one face, or of none —
 * or every face there is.
 */
export type FaceGroup = { personKey: string } | { seenOnce: true } | { everyone: true };

/** The faces of a group, as a SQL condition on `photo_faces` aliased `f`, with its parameter. */
function groupCondition(group: FaceGroup): { sql: string; params: unknown[] } {
    if ('personKey' in group) return { sql: 'f.person_key = ?', params: [group.personKey] };
    if ('everyone' in group) return { sql: 'TRUE', params: [] };
    return {
        sql: `(f.person_key IS NULL OR f.person_key IN (
                  SELECT person_key FROM photo_faces
                  WHERE person_key IS NOT NULL
                  GROUP BY person_key HAVING COUNT(*) = 1))`,
        params: [],
    };
}

/** One face, to flip through: where it is, when, and what Photos guessed from it. */
export interface FlipFace {
    uuid: string;
    asset: string;
    /** Wall-clock "YYYY-MM-DD HH:MM:SS" of its photo. */
    taken: string;
    personKey: string | null;
    centerX: number;
    centerY: number;
    size: number;
    roll: number | null;
    yaw: number | null;
    quality: number | null;
    blur: number | null;
    /** The codes Photos stored, by attribute; missing where it guessed nothing. */
    attributes: Partial<Record<FaceAttributeId, number>>;
}

export interface FlipFaces {
    /** The faces at least `minSize` across, in the order they were taken. */
    faces: FlipFace[];
    /** All of the group's faces, the small ones included. */
    total: number;
}

/**
 * A group's faces, in time, keeping those large enough to be seen: Photos
 * measures a face's size as a share of the picture's longer side, and a
 * preview is only a thousand pixels across.
 */
export async function getFlipFaces(group: FaceGroup, minSize: number): Promise<FlipFaces> {
    if (!(await hasFaces())) return { faces: [], total: 0 };
    const where = groupCondition(group);
    const attributes = FACE_ATTRIBUTES.map(({ id }) => attributeColumn(id));
    const rows = await query<{
        uuid: string;
        asset: string;
        taken: string;
        personKey: SqlText;
        centerX: SqlNumber;
        centerY: SqlNumber;
        size: SqlNumber;
        roll: SqlNumber;
        yaw: SqlNumber;
        quality: SqlNumber;
        blur: SqlNumber;
        big: boolean;
        [attribute: string]: unknown;
    }>(
        `SELECT f.uuid, f.asset, CAST(p.timestamp AS VARCHAR) AS taken,
                f.person_key AS personKey, f.center_x AS centerX, f.center_y AS centerY,
                f.size, f.roll, f.yaw, f.quality, f.blur,
                (f.center_x IS NOT NULL AND f.center_y IS NOT NULL AND f.size >= ?) AS big,
                ${attributes.map((c, i) => `f.${c} AS a${i}`).join(', ')}
         FROM photo_faces f JOIN photos p ON p.source = f.source AND p.uuid = f.asset
         WHERE ${where.sql}
         ORDER BY p.timestamp, f.uuid`,
        [minSize, ...where.params]
    );
    const faces: FlipFace[] = [];
    for (const row of rows) {
        if (!row.big) continue;
        const guessed: FlipFace['attributes'] = {};
        FACE_ATTRIBUTES.forEach(({ id }, i) => {
            const code = row[`a${i}`];
            if (code != null) guessed[id] = Number(code);
        });
        faces.push({
            uuid: row.uuid,
            asset: row.asset,
            taken: row.taken,
            personKey: row.personKey,
            centerX: Number(row.centerX),
            centerY: Number(row.centerY),
            size: Number(row.size),
            roll: num(row.roll),
            yaw: num(row.yaw),
            quality: num(row.quality),
            blur: num(row.blur),
            attributes: guessed,
        });
    }
    return { faces, total: rows.length };
}

/** A face in a photo, beside the one being looked at. */
export interface FrameFace {
    uuid: string;
    asset: string;
    personKey: string | null;
    person: string | null;
    /** How many faces Photos grouped under that person in the whole library. */
    personFaces: number;
    centerX: number | null;
    centerY: number | null;
    size: number | null;
}

/**
 * Every face in the photos a group's faces are in, the group's own included:
 * a photo holds several faces, and each of them a person with faces in other
 * photos. Keyed by photo.
 */
export async function getFrames(group: FaceGroup): Promise<Map<string, FrameFace[]>> {
    const frames = new Map<string, FrameFace[]>();
    if (!(await hasFaces())) return frames;
    const where = groupCondition(group);
    const rows = await query<{
        uuid: string;
        asset: string;
        personKey: SqlText;
        person: SqlText;
        personFaces: SqlNumber;
        centerX: SqlNumber;
        centerY: SqlNumber;
        size: SqlNumber;
    }>(
        `WITH counts AS (
            SELECT person_key, CAST(COUNT(*) AS DOUBLE) AS n FROM photo_faces
            WHERE person_key IS NOT NULL GROUP BY person_key
         ),
         shots AS (SELECT DISTINCT f.source, f.asset FROM photo_faces f WHERE ${where.sql})
         SELECT o.uuid, o.asset, o.person_key AS personKey, o.person,
                COALESCE(c.n, 1) AS personFaces,
                o.center_x AS centerX, o.center_y AS centerY, o.size
         FROM photo_faces o
         JOIN shots s ON s.source = o.source AND s.asset = o.asset
         LEFT JOIN counts c ON c.person_key = o.person_key
         ORDER BY o.asset, o.center_x`,
        where.params
    );
    for (const row of rows) {
        const face: FrameFace = {
            uuid: row.uuid,
            asset: row.asset,
            personKey: row.personKey,
            person: row.person,
            personFaces: Number(row.personFaces),
            centerX: num(row.centerX),
            centerY: num(row.centerY),
            size: num(row.size),
        };
        const list = frames.get(row.asset);
        if (list) list.push(face);
        else frames.set(row.asset, [face]);
    }
    return frames;
}

/** How many faces Photos found, people's only. */
export async function getFaceCount(): Promise<number> {
    if (!(await hasFaces())) return 0;
    const [row] = await query<{ n: SqlNumber }>(
        `SELECT CAST(COUNT(*) AS DOUBLE) AS n FROM photo_faces`
    );
    return Number(row?.n ?? 0);
}

/** How many faces Photos met only once: the people of one face, and the faces of nobody. */
export async function getSeenOnceCount(): Promise<number> {
    if (!(await hasFaces())) return 0;
    const where = groupCondition({ seenOnce: true });
    const [row] = await query<{ n: SqlNumber }>(
        `SELECT CAST(COUNT(*) AS DOUBLE) AS n FROM photo_faces f WHERE ${where.sql}`,
        where.params
    );
    return Number(row?.n ?? 0);
}

/**
 * What the faces page ranks people by. Some are Photos' guesses, counted
 * face by face (the share of a person's faces it guessed smiling); others
 * what it measured (how far the head was turned, on a typical face).
 */
export const PERSON_TRAITS = [
    'smile',
    'camera',
    'tilt',
    'close',
    'eyes',
    'glasses',
    'covered',
    'age',
] as const;

export type PersonTraitId = (typeof PERSON_TRAITS)[number];

/** Each trait as SQL over one person's rows of `photo_faces`: its value, and the faces it rests on. */
function traitSql(trait: PersonTraitId): { value: string; faces: string } {
    const share = (attribute: FaceAttributeId, codes: number[]) => {
        const column = attributeColumn(attribute);
        return {
            value: `AVG(CASE WHEN ${column} IN (${codes.join(', ')}) THEN 1.0
                             WHEN ${column} IS NOT NULL THEN 0.0 END)`,
            faces: `COUNT(${column})`,
        };
    };
    switch (trait) {
        case 'smile':
            return share('smile', [2]);
        case 'eyes':
            return share('eyes', [1]);
        case 'glasses':
            return share('glasses', [1, 2]);
        case 'covered':
            return share('face_mask', [1]);
        case 'age': {
            const column = attributeColumn('age');
            return { value: `AVG(${column})`, faces: `COUNT(${column})` };
        }
        // The typical face, not the mean: a photo turned on its side puts a
        // tilt of half a turn on every face in it.
        case 'camera':
            return { value: 'MEDIAN(ABS(yaw))', faces: 'COUNT(yaw)' };
        case 'tilt':
            return { value: 'MEDIAN(ABS(roll))', faces: 'COUNT(roll)' };
        case 'close':
            return { value: 'MEDIAN(size)', faces: 'COUNT(size)' };
    }
}

/** A face to cut out and show: where it is, and its tilt. */
export interface FaceCutSpot extends FaceSpot {
    uuid: string;
    roll: number | null;
}

export interface PersonTraits {
    personKey: string;
    name: string | null;
    faces: number;
    /** The face to show for them: Photos' own pick, or their largest. */
    face: FaceCutSpot | null;
    /** Each trait, with the faces it rests on; missing where none carries it. */
    traits: Partial<Record<PersonTraitId, { value: number; faces: number }>>;
}

/** The people of the library — named, or met often enough — trait by trait. */
export async function getPeopleTraits(minFaces = UNNAMED_MIN_FACES): Promise<PersonTraits[]> {
    if (!(await hasFaces())) return [];
    const traits = PERSON_TRAITS.map((id) => ({ id, ...traitSql(id) }));
    const rows = await query<Record<string, unknown>>(
        `WITH grouped AS (
            SELECT * FROM photo_faces WHERE person_key IS NOT NULL
         ),
         avatar AS (
            SELECT person_key, uuid, asset, center_x, center_y, size, roll
            FROM grouped
            WHERE center_x IS NOT NULL AND size > 0
            QUALIFY ROW_NUMBER() OVER (
                PARTITION BY person_key ORDER BY key_face DESC, size DESC
            ) = 1
         ),
         summed AS (
            SELECT person_key, ANY_VALUE(person) AS name, CAST(COUNT(*) AS DOUBLE) AS faces,
                   ${traits
                       .map(
                           (t, i) => `CAST(${t.value} AS DOUBLE) AS v${i},
                                      CAST(${t.faces} AS DOUBLE) AS n${i}`
                       )
                       .join(', ')}
            FROM grouped
            GROUP BY person_key
            HAVING ANY_VALUE(person) IS NOT NULL OR COUNT(*) >= ?
         )
         SELECT s.*, a.uuid AS faceUuid, a.asset AS faceAsset,
                a.center_x AS faceX, a.center_y AS faceY, a.size AS faceSize, a.roll AS faceRoll
         FROM summed s LEFT JOIN avatar a ON a.person_key = s.person_key
         ORDER BY s.faces DESC, s.person_key`,
        [Math.max(1, Math.floor(minFaces))]
    );
    return rows.map((row) => {
        const out: PersonTraits['traits'] = {};
        traits.forEach(({ id }, i) => {
            const value = row[`v${i}`];
            const faces = Number(row[`n${i}`] ?? 0);
            if (value != null && faces > 0) out[id] = { value: Number(value), faces };
        });
        const n = (key: string) => num(row[key] as SqlNumber);
        const x = n('faceX');
        const y = n('faceY');
        const size = n('faceSize');
        return {
            personKey: String(row.personKey),
            name: row.name == null ? null : String(row.name),
            faces: Number(row.faces),
            face:
                row.faceUuid != null && x != null && y != null && size != null
                    ? {
                          uuid: String(row.faceUuid),
                          asset: String(row.faceAsset),
                          centerX: x,
                          centerY: y,
                          size,
                          roll: n('faceRoll'),
                      }
                    : null,
            traits: out,
        };
    });
}

/** A face with its faceprint, for the map of resemblance. */
export interface PrintedFace {
    uuid: string;
    asset: string;
    taken: string;
    personKey: string | null;
    person: string | null;
    /** How many faces Photos grouped under that person in the whole library. */
    personFaces: number;
    centerX: number;
    centerY: number;
    size: number;
    roll: number | null;
    yaw: number | null;
    /** The device that took the photo, from its EXIF. */
    camera: string | null;
    /** Photos' guesses the map can be coloured by. */
    attributes: Partial<Record<FaceAttributeId, number>>;
    print: Float32Array;
}

/** The guesses the map of resemblance can be coloured by. */
const PRINTED_ATTRIBUTES: FaceAttributeId[] = ['gender', 'age', 'smile', 'glasses', 'facial_hair'];

/**
 * A list column's numbers. In the browser DuckDB hands a list back as an
 * Arrow vector, read by `get(i)` — iterating it yields nothing usable — and
 * in Node as a plain array.
 */
export function floats(value: unknown): Float32Array | null {
    if (value == null) return null;
    if (Array.isArray(value)) return Float32Array.from(value, Number);
    const list = value as { length?: number; get?: (i: number) => unknown };
    if (typeof list.get === 'function' && typeof list.length === 'number') {
        const out = new Float32Array(list.length);
        for (let i = 0; i < list.length; i++) out[i] = Number(list.get(i));
        return out;
    }
    if (ArrayBuffer.isView(value)) return Float32Array.from(value as unknown as ArrayLike<number>);
    return null;
}

/** Every face whose faceprint could be read, in the order they were taken. */
export async function getPrintedFaces(): Promise<PrintedFace[]> {
    if (!(await hasFaces())) return [];
    const rows = await query<{
        uuid: string;
        asset: string;
        taken: string;
        personKey: SqlText;
        person: SqlText;
        personFaces: SqlNumber;
        centerX: SqlNumber;
        centerY: SqlNumber;
        size: SqlNumber;
        roll: SqlNumber;
        yaw: SqlNumber;
        camera: SqlText;
        print: unknown;
        [attribute: string]: unknown;
    }>(
        `WITH counts AS (
            SELECT person_key, CAST(COUNT(*) AS DOUBLE) AS n FROM photo_faces
            WHERE person_key IS NOT NULL GROUP BY person_key
         )
         SELECT f.uuid, f.asset, CAST(p.timestamp AS VARCHAR) AS taken,
                f.person_key AS personKey, f.person, COALESCE(c.n, 1) AS personFaces,
                f.center_x AS centerX, f.center_y AS centerY, f.size, f.roll, f.yaw,
                NULLIF(TRIM(p.camera_model), '') AS camera,
                ${PRINTED_ATTRIBUTES.map((id, i) => `f.${attributeColumn(id)} AS a${i}`).join(', ')},
                f.print
         FROM photo_faces f
         JOIN photos p ON p.source = f.source AND p.uuid = f.asset
         LEFT JOIN counts c ON c.person_key = f.person_key
         WHERE f.print IS NOT NULL AND f.center_x IS NOT NULL AND f.size > 0
         ORDER BY p.timestamp, f.uuid`
    );
    return rows.flatMap((row) => {
        const print = floats(row.print);
        if (!print?.length || !print.every(Number.isFinite)) return [];
        const attributes: PrintedFace['attributes'] = {};
        PRINTED_ATTRIBUTES.forEach((id, i) => {
            const code = row[`a${i}`];
            if (code != null) attributes[id] = Number(code);
        });
        return [
            {
                uuid: row.uuid,
                asset: row.asset,
                taken: row.taken,
                personKey: row.personKey,
                person: row.person,
                personFaces: Number(row.personFaces),
                centerX: Number(row.centerX),
                centerY: Number(row.centerY),
                size: Number(row.size),
                roll: num(row.roll),
                yaw: num(row.yaw),
                camera: row.camera ?? null,
                attributes,
                print,
            },
        ];
    });
}
