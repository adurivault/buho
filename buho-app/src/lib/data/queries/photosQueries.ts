import { EXPLORER_POINT_SQL, facetSql, type ExplorerPoint } from './points';
import { query } from '#lib/data/db/index.ts';
import {
    FACE_ATTRIBUTES,
    PHOTO_SCORES,
    type FaceAttributeId,
    type PhotoScoreId,
} from '#lib/types/photos.ts';
import { attributeColumn, byId, hasFaces, listSql, scoreColumn } from './photoColumns';
import { openedBucket } from '#lib/photos/scores.ts';

/** Reads of `photos` and `photo_faces`, for the explorer, the scores page and the faces page. */

const SCORE_IDS = PHOTO_SCORES.map(({ id }) => id);
const ATTRIBUTE_IDS = FACE_ATTRIBUTES.map(({ id }) => id);

/** What kind of shot a row is, in the words the explorer's pie uses. */
const KIND_SQL = `CASE
    WHEN subtype = 'screenshot' THEN 'Screenshot'
    WHEN subtype = 'screen-recording' THEN 'Screen recording'
    WHEN subtype = 'live' THEN 'Live Photo'
    WHEN subtype = 'panorama' THEN 'Panorama'
    WHEN kind = 'video' THEN 'Video'
    ELSE 'Photo' END`;

/**
 * The apps a library names most, by bundle id, in the UI's own words: their
 * display names are in the language of the device that imported them, and
 * the system's say nothing (`SpringBoard` is the screenshot).
 */
const KNOWN_IMPORTERS: Record<string, string> = {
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
function originSql(alias = ''): string {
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

// --- Explorer -----------------------------------------------------------------

export interface PhotoBasePoint extends ExplorerPoint {
    uuid: string;
    fKind: string;
    fOrigin: string;
    fCamera: string;
    filename: string | null;
    favorite: boolean;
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
    const rows = await query<
        Omit<PhotoBasePoint, 'views' | 'fOpened' | 'scores'> & {
            views: number | null;
            scores: (number | null)[];
        }
    >(`
        SELECT
            p.uuid,
            ${EXPLORER_POINT_SQL},
            filename,
            ${KIND_SQL} AS f_kind,
            ${ORIGIN_SQL} AS f_origin,
            ${facetSql('camera_model')} AS f_camera,
            COALESCE(people, []) AS people,
            ${faces ? 'COALESCE(f.keys, [])' : '[]::VARCHAR[]'} AS person_keys,
            favorite,
            views,
            ${listSql(SCORE_IDS.map(scoreColumn))} AS scores
        FROM photos p ${faces}
        ORDER BY timestamp, p.uuid
    `);
    return rows.map((row) => {
        const views = row.views ?? NaN;
        return {
            ...row,
            views,
            fOpened: openedBucket(views),
            scores: Float64Array.from(row.scores, (score) => score ?? NaN),
        };
    });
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
const UNNAMED_MIN_FACES = 5;

/** The people in the library — named, or met often enough — with the face to show for each. */
export async function getPeople(minFaces = UNNAMED_MIN_FACES): Promise<PersonSummary[]> {
    if (!(await hasFaces())) return [];
    const rows = await query<{
        personKey: string;
        name: string | null;
        faces: number;
        asset: string | null;
        centerX: number | null;
        centerY: number | null;
        size: number | null;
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
                COUNT(*) AS faces,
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
        faces: row.faces,
        face:
            row.asset && row.centerX != null && row.centerY != null && row.size != null
                ? {
                      asset: row.asset,
                      centerX: row.centerX,
                      centerY: row.centerY,
                      size: row.size,
                  }
                : null,
    }));
}

// --- Scores -------------------------------------------------------------------

/** How many pictures carry each score: the ones at 0 are not computed here. */
export async function getScoreCounts(): Promise<Partial<Record<PhotoScoreId, number>>> {
    const [{ counts }] = await query<{ counts: number[] }>(
        `SELECT ${listSql(SCORE_IDS.map((id) => `COUNT(${scoreColumn(id)})`))} AS counts FROM photos`
    );
    return byId(
        SCORE_IDS,
        counts.map((count) => count || null)
    );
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
    return query<FieldPoint>(`SELECT uuid, CAST(timestamp AS VARCHAR) AS taken, ${cx} AS x, ${cy} AS y
         FROM photos WHERE ${cx} IS NOT NULL AND ${cy} IS NOT NULL
         ORDER BY timestamp`);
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
    const columns = SCORE_IDS.map(scoreColumn);
    // NULL over no picture at all, and so for a score this one does not have.
    const shareBelow = (column: string) =>
        `(SELECT AVG(CASE WHEN p.${column} < me.${column} THEN 1.0 ELSE 0.0 END)
          FROM photos p WHERE p.${column} IS NOT NULL AND me.${column} IS NOT NULL)`;
    const [row] = await query<
        Omit<PhotoDetail, 'people' | 'scores' | 'below'> & {
            people: string[] | null;
            scores: (number | null)[];
            below: (number | null)[];
        }
    >(
        `WITH me AS (SELECT * FROM photos WHERE uuid = ? LIMIT 1)
         SELECT me.uuid, CAST(me.timestamp AS VARCHAR) AS taken, me.filename,
                ${KIND_SQL.replace(/\b(subtype|kind)\b/g, 'me.$1')} AS kind,
                me.width, me.height, me.camera_model, me.lens,
                ${originSql('me.')} AS origin,
                me.favorite, me.edited, me.people,
                ${listSql(columns.map((column) => `me.${column}`))} AS scores,
                ${listSql(columns.map(shareBelow))} AS below
         FROM me`,
        [uuid]
    );
    if (!row) return null;
    return {
        ...row,
        people: row.people ?? [],
        scores: byId(SCORE_IDS, row.scores),
        below: byId(SCORE_IDS, row.below),
    };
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
    const rows = await query<
        Omit<FlipFace, 'attributes'> & { big: boolean; guesses: (number | null)[] }
    >(
        `SELECT f.uuid, f.asset, CAST(p.timestamp AS VARCHAR) AS taken,
                f.person_key, f.center_x, f.center_y, f.size, f.roll, f.yaw, f.quality, f.blur,
                (f.center_x IS NOT NULL AND f.center_y IS NOT NULL AND f.size >= ?) AS big,
                ${listSql(ATTRIBUTE_IDS.map((id) => `f.${attributeColumn(id)}`))} AS guesses
         FROM photo_faces f JOIN photos p ON p.source = f.source AND p.uuid = f.asset
         WHERE ${where.sql}
         ORDER BY p.timestamp, f.uuid`,
        [minSize, ...where.params]
    );
    return {
        faces: rows
            .filter((row) => row.big)
            .map(({ big: _, guesses, ...face }) => ({
                ...face,
                attributes: byId(ATTRIBUTE_IDS, guesses),
            })),
        total: rows.length,
    };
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
    const rows = await query<FrameFace>(
        `WITH counts AS (
            SELECT person_key, COUNT(*) AS n FROM photo_faces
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
    for (const face of rows) {
        const list = frames.get(face.asset);
        if (list) list.push(face);
        else frames.set(face.asset, [face]);
    }
    return frames;
}

/** How many faces Photos found, people's only. */
export async function getFaceCount(): Promise<number> {
    if (!(await hasFaces())) return 0;
    const [row] = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM photo_faces`);
    return row.n;
}

/** How many faces Photos met only once: the people of one face, and the faces of nobody. */
export async function getSeenOnceCount(): Promise<number> {
    if (!(await hasFaces())) return 0;
    const where = groupCondition({ seenOnce: true });
    const [row] = await query<{ n: number }>(
        `SELECT COUNT(*) AS n FROM photo_faces f WHERE ${where.sql}`,
        where.params
    );
    return row.n;
}

/**
 * What the faces page ranks people by. Some are Photos' guesses, counted
 * face by face (the share of a person's faces it guessed smiling); others
 * what it measured (how far the head was turned, on a typical face).
 */
const PERSON_TRAITS = [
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
    const rows = await query<{
        personKey: string;
        name: string | null;
        faces: number;
        faceUuid: string | null;
        faceAsset: string | null;
        faceX: number | null;
        faceY: number | null;
        faceSize: number | null;
        faceRoll: number | null;
        figures: (number | null)[];
        restingOn: number[];
    }>(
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
            SELECT person_key, ANY_VALUE(person) AS name, COUNT(*) AS faces,
                   ${listSql(traits.map((trait) => `CAST(${trait.value} AS DOUBLE)`))} AS figures,
                   ${listSql(traits.map((trait) => trait.faces))} AS resting_on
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
        const { faceUuid, faceAsset, faceX, faceY, faceSize } = row;
        const known: PersonTraits['traits'] = {};
        traits.forEach(({ id }, i) => {
            const value = row.figures[i];
            if (value !== null) known[id] = { value, faces: row.restingOn[i] };
        });
        return {
            personKey: row.personKey,
            name: row.name,
            faces: row.faces,
            face:
                faceUuid !== null &&
                faceAsset !== null &&
                faceX !== null &&
                faceY !== null &&
                faceSize !== null
                    ? {
                          uuid: faceUuid,
                          asset: faceAsset,
                          centerX: faceX,
                          centerY: faceY,
                          size: faceSize,
                          roll: row.faceRoll,
                      }
                    : null,
            traits: known,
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

/** Every face whose faceprint could be read, in the order they were taken. */
export async function getPrintedFaces(): Promise<PrintedFace[]> {
    if (!(await hasFaces())) return [];
    const rows = await query<
        Omit<PrintedFace, 'attributes' | 'print'> & { guesses: (number | null)[]; print: number[] }
    >(
        `WITH counts AS (
            SELECT person_key, COUNT(*) AS n FROM photo_faces
            WHERE person_key IS NOT NULL GROUP BY person_key
         )
         SELECT f.uuid, f.asset, CAST(p.timestamp AS VARCHAR) AS taken,
                f.person_key AS personKey, f.person, COALESCE(c.n, 1) AS personFaces,
                f.center_x AS centerX, f.center_y AS centerY, f.size, f.roll, f.yaw,
                NULLIF(TRIM(p.camera_model), '') AS camera,
                ${listSql(PRINTED_ATTRIBUTES.map((id) => `f.${attributeColumn(id)}`))} AS guesses,
                f.print
         FROM photo_faces f
         JOIN photos p ON p.source = f.source AND p.uuid = f.asset
         LEFT JOIN counts c ON c.person_key = f.person_key
         WHERE f.print IS NOT NULL AND f.center_x IS NOT NULL AND f.size > 0
         ORDER BY p.timestamp, f.uuid`
    );
    return rows
        .filter(({ print }) => print.length > 0 && print.every(Number.isFinite))
        .map(({ guesses, print, ...face }) => ({
            ...face,
            attributes: byId(PRINTED_ATTRIBUTES, guesses),
            print: Float32Array.from(print),
        }));
}
