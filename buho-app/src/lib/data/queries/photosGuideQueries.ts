import { query, validateIdentifier } from '#lib/data/db/index.ts';
import {
    FACE_ATTRIBUTES,
    PHOTO_SCORES,
    type FaceAttributeId,
    type PhotoScoreId,
    type PhotoSubtype,
} from '#lib/types/photos.ts';
import type { SqlNumber, SqlText } from './common';

/**
 * The reads behind the photos guide: the library as a whole, one picture's
 * stored row, and what the Photos app keeps without showing it — view counts,
 * burst frames, faces and the guesses about them, scores.
 *
 * Score and attribute columns are only spliced in from the lists in
 * `types/photos.ts`, each checked by `validateIdentifier` on the way.
 */

const num = (value: SqlNumber | undefined): number | null => (value == null ? null : Number(value));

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

/**
 * A face the app analysed: it holds at least one guess. The yes-or-no flags
 * are left out of the test, since they are only kept for analysed faces.
 */
const ANALYSED_SQL = FACE_ATTRIBUTES.filter((a) => !('flag' in a))
    .map(({ id }) => `${attributeColumn(id)} IS NOT NULL`)
    .join(' OR ');

// --- The library --------------------------------------------------------------

export interface PhotoGuideSummary {
    photos: number;
    videos: number;
    firstDate: string | null;
    lastDate: string | null;
}

export async function getPhotoGuideSummary(): Promise<PhotoGuideSummary> {
    const [row] = await query<Record<string, SqlNumber | SqlText>>(`
        SELECT
            CAST(COUNT(*) FILTER (WHERE kind = 'photo') AS DOUBLE) AS photos,
            CAST(COUNT(*) FILTER (WHERE kind = 'video') AS DOUBLE) AS videos,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date
        FROM photos
    `);
    return {
        photos: Number(row?.photos ?? 0),
        videos: Number(row?.videos ?? 0),
        firstDate: (row?.firstDate as SqlText) ?? null,
        lastDate: (row?.lastDate as SqlText) ?? null,
    };
}

// --- One picture --------------------------------------------------------------

/** The scores the guide prints in a picture's row. */
export const ROW_SCORES = ['overall', 'curation', 'pleasant_composition', 'failure'] as const;

/** One picture as it was stored: what the guide puts back into the library's columns. */
export interface StoredPhotoRow {
    uuid: string;
    /** "YYYY-MM-DD HH:MM:SS", on the clock where it was taken. */
    timestamp: string;
    utcOffsetMinutes: number | null;
    kind: 'photo' | 'video';
    subtype: PhotoSubtype | null;
    lat: number | null;
    lon: number | null;
    favorite: boolean;
    views: number | null;
    shares: number | null;
    faces: number;
    scores: Partial<Record<(typeof ROW_SCORES)[number], number>>;
}

export async function getStoredPhotoRow(uuid: string): Promise<StoredPhotoRow | null> {
    const [row] = await query<Record<string, unknown>>(
        `SELECT uuid, CAST(timestamp AS VARCHAR) AS timestamp, utc_offset_min, kind, subtype,
                lat, lon, favorite, views, shares, faces,
                ${ROW_SCORES.map((id, i) => `${scoreColumn(id)} AS s${i}`).join(', ')}
         FROM photos WHERE uuid = ? LIMIT 1`,
        [uuid]
    );
    if (!row) return null;
    const number = (value: unknown) => num(value as SqlNumber);
    const scores: StoredPhotoRow['scores'] = {};
    ROW_SCORES.forEach((id, i) => {
        const value = number(row[`s${i}`]);
        if (value != null) scores[id] = value;
    });
    return {
        uuid: String(row.uuid),
        timestamp: String(row.timestamp).slice(0, 19),
        utcOffsetMinutes: number(row.utcOffsetMin),
        kind: row.kind === 'video' ? 'video' : 'photo',
        subtype: row.subtype == null ? null : (String(row.subtype) as PhotoSubtype),
        lat: number(row.lat),
        lon: number(row.lon),
        favorite: !!row.favorite,
        views: number(row.views),
        shares: number(row.shares),
        faces: number(row.faces) ?? 0,
        scores,
    };
}

/** The picture the app scores highest overall; any picture when none is scored. */
export async function getTopPhotoUuid(): Promise<string | null> {
    const [row] = await query<{ uuid: string }>(`
        SELECT uuid FROM photos
        ORDER BY score_overall DESC NULLS LAST, timestamp, uuid
        LIMIT 1
    `);
    return row?.uuid ?? null;
}

/** Any photo (not a video), picked at random. */
export async function getRandomPhotoUuid(): Promise<string | null> {
    const [row] = await query<{ uuid: string }>(`
        SELECT uuid FROM photos WHERE kind = 'photo' ORDER BY random() LIMIT 1
    `);
    return row?.uuid ?? null;
}

// --- View counts and bursts ---------------------------------------------------

export interface OpenedPhoto {
    uuid: string;
    date: string;
    kind: 'photo' | 'video';
    views: number;
}

export interface OpenedCounts {
    /** Pictures the app keeps a view count for. */
    counted: number;
    /** Of those, the ones at zero. */
    never: number;
    /** The highest counts, highest first. */
    top: OpenedPhoto[];
}

export async function getOpened(limit = 30): Promise<OpenedCounts> {
    const [counts] = await query<{ counted: SqlNumber; never: SqlNumber }>(`
        SELECT CAST(COUNT(views) AS DOUBLE) AS counted,
               CAST(COUNT(*) FILTER (WHERE views = 0) AS DOUBLE) AS never
        FROM photos
    `);
    const top = await query<{ uuid: string; date: string; kind: string; views: SqlNumber }>(
        `SELECT uuid, CAST(date AS VARCHAR) AS date, kind, CAST(views AS DOUBLE) AS views
         FROM photos WHERE views > 0
         ORDER BY views DESC, timestamp, uuid LIMIT ?`,
        [Math.max(1, Math.floor(limit))]
    );
    return {
        counted: Number(counts?.counted ?? 0),
        never: Number(counts?.never ?? 0),
        top: top.map((row) => ({
            uuid: row.uuid,
            date: row.date,
            kind: row.kind === 'video' ? 'video' : 'photo',
            views: Number(row.views),
        })),
    };
}

export interface BurstShot {
    /** The frame the library shows. */
    uuid: string;
    date: string;
    time: string;
    /** Frames taken, the one shown included. */
    frames: number;
}

export async function getBursts(): Promise<BurstShot[]> {
    const rows = await query<{ uuid: string; date: string; time: string; frames: SqlNumber }>(`
        SELECT uuid, CAST(date AS VARCHAR) AS date, strftime(timestamp, '%H:%M') AS time,
               CAST(GREATEST(COALESCE(burst_frames, 1), 1) AS DOUBLE) AS frames
        FROM photos WHERE burst
        ORDER BY timestamp, uuid
    `);
    return rows.map((row) => ({
        uuid: row.uuid,
        date: row.date,
        time: row.time,
        frames: Number(row.frames),
    }));
}

// --- Faces --------------------------------------------------------------------

export interface FaceSummary {
    faces: number;
    /** Pictures with at least one face. */
    pictures: number;
    /** People the app grouped faces into, named or not. */
    people: number;
    /** Of those, the ones someone named. */
    named: number;
    /** People with a single face: the app makes a person of every face it cannot match. */
    seenOnce: number;
    /** Faces the app made guesses about. */
    analysed: number;
}

export async function getFaceSummary(): Promise<FaceSummary | null> {
    if (!(await hasFaces())) return null;
    const [once] = await query<{ n: SqlNumber }>(`
        SELECT CAST(COUNT(*) AS DOUBLE) AS n FROM (
            SELECT person_key FROM photo_faces WHERE person_key IS NOT NULL
            GROUP BY person_key HAVING COUNT(*) = 1
        )
    `);
    const [row] = await query<Record<string, SqlNumber>>(`
        SELECT CAST(COUNT(*) AS DOUBLE) AS faces,
               CAST(COUNT(DISTINCT asset) AS DOUBLE) AS pictures,
               CAST(COUNT(DISTINCT person_key) AS DOUBLE) AS people,
               CAST(COUNT(DISTINCT person_key) FILTER (WHERE person IS NOT NULL) AS DOUBLE) AS named,
               CAST(COUNT(*) FILTER (WHERE ${ANALYSED_SQL}) AS DOUBLE) AS analysed
        FROM photo_faces
    `);
    const n = (key: string) => Number(row?.[key] ?? 0);
    return {
        faces: n('faces'),
        pictures: n('pictures'),
        people: n('people'),
        named: n('named'),
        seenOnce: Number(once?.n ?? 0),
        analysed: n('analysed'),
    };
}

/** One face, with what the app guessed about it and about the rest of its person's faces. */
export interface FaceCard {
    uuid: string;
    /** The picture it is in. */
    asset: string;
    date: string;
    centerX: number;
    centerY: number;
    size: number;
    personKey: string | null;
    /** The person's name, when someone gave one. */
    person: string | null;
    /** Faces grouped under the same person, this one included. */
    personFaces: number;
    attributes: Partial<Record<FaceAttributeId, number>>;
    /** How many different age groups and genders the app gave that person's faces. */
    personAges: number;
    personGenders: number;
}

/**
 * A face to show, analysed and placed in its picture: the one the app shows
 * for the person with the most faces, or any one at random.
 */
export async function getFaceCard(pick: 'top' | 'random' = 'top'): Promise<FaceCard | null> {
    if (!(await hasFaces())) return null;
    const columns = FACE_ATTRIBUTES.map(({ id }) => attributeColumn(id));
    const where = `(${ANALYSED_SQL}) AND f.center_x IS NOT NULL AND f.size > 0`;
    const choose =
        pick === 'top'
            ? `JOIN (
                   SELECT person_key FROM photo_faces WHERE person_key IS NOT NULL
                   GROUP BY person_key ORDER BY COUNT(*) DESC, person_key LIMIT 1
               ) top USING (person_key)
               WHERE ${where}
               ORDER BY f.key_face DESC, f.size DESC, f.uuid`
            : `WHERE ${where} ORDER BY random()`;
    const [row] = await query<Record<string, unknown>>(
        `SELECT f.uuid, f.asset, CAST(p.date AS VARCHAR) AS date, f.center_x, f.center_y, f.size,
                f.person_key, f.person,
                ${columns.map((c, i) => `f.${c} AS a${i}`).join(', ')}
         FROM photo_faces f JOIN photos p ON p.source = f.source AND p.uuid = f.asset
         ${choose}
         LIMIT 1`
    );
    if (!row) return null;
    const attributes: FaceCard['attributes'] = {};
    FACE_ATTRIBUTES.forEach(({ id }, i) => {
        const value = num(row[`a${i}`] as SqlNumber);
        if (value != null) attributes[id] = value;
    });
    const personKey = row.personKey == null ? null : String(row.personKey);
    let spread = { faces: 1, ages: attributes.age == null ? 0 : 1, genders: 0 };
    if (attributes.gender != null) spread.genders = 1;
    if (personKey) {
        const [person] = await query<{ faces: SqlNumber; ages: SqlNumber; genders: SqlNumber }>(
            `SELECT CAST(COUNT(*) AS DOUBLE) AS faces,
                    CAST(COUNT(DISTINCT ${attributeColumn('age')}) AS DOUBLE) AS ages,
                    CAST(COUNT(DISTINCT ${attributeColumn('gender')}) AS DOUBLE) AS genders
             FROM photo_faces WHERE person_key = ?`,
            [personKey]
        );
        spread = {
            faces: Number(person?.faces ?? 1),
            ages: Number(person?.ages ?? 0),
            genders: Number(person?.genders ?? 0),
        };
    }
    return {
        uuid: String(row.uuid),
        asset: String(row.asset),
        date: String(row.date),
        centerX: Number(row.centerX),
        centerY: Number(row.centerY),
        size: Number(row.size),
        personKey,
        person: row.person == null ? null : String(row.person),
        personFaces: spread.faces,
        attributes,
        personAges: spread.ages,
        personGenders: spread.genders,
    };
}

export interface GuessCount {
    attribute: FaceAttributeId;
    code: number;
    faces: number;
}

/** For every guess the app makes, how many faces got each code. */
export async function getGuessCensus(): Promise<GuessCount[]> {
    if (!(await hasFaces())) return [];
    const parts = FACE_ATTRIBUTES.map(({ id }) => {
        const column = attributeColumn(id);
        return `SELECT '${id}' AS attribute, ${column} AS code, CAST(COUNT(*) AS DOUBLE) AS faces
                FROM photo_faces WHERE ${column} IS NOT NULL GROUP BY ${column}`;
    });
    const rows = await query<{ attribute: string; code: SqlNumber; faces: SqlNumber }>(
        `${parts.join(' UNION ALL ')} ORDER BY attribute, code`
    );
    return rows.map((row) => ({
        attribute: row.attribute as FaceAttributeId,
        code: Number(row.code),
        faces: Number(row.faces),
    }));
}

// --- Scores -------------------------------------------------------------------

export interface ScoreSpread {
    /** Pictures with the score. */
    scored: number;
    median: number | null;
    /** Pictures per bin, `bins` of them across 0 to 1. */
    counts: number[];
}

/** How the overall score spreads over the library, in equal bins from 0 to 1. */
export async function getOverallSpread(bins = 40): Promise<ScoreSpread> {
    const n = Math.max(1, Math.floor(bins));
    const rows = await query<{ bin: SqlNumber; pictures: SqlNumber }>(
        `SELECT CAST(LEAST(GREATEST(FLOOR(score_overall * ?), 0), ? - 1) AS INTEGER) AS bin,
                CAST(COUNT(*) AS DOUBLE) AS pictures
         FROM photos WHERE score_overall IS NOT NULL
         GROUP BY ALL`,
        [n, n]
    );
    const counts = Array.from({ length: n }, () => 0);
    for (const row of rows) counts[Number(row.bin)] += Number(row.pictures);
    const [stats] = await query<{ median: SqlNumber }>(
        `SELECT quantile_cont(score_overall, 0.5) AS median FROM photos WHERE score_overall IS NOT NULL`
    );
    return {
        scored: counts.reduce((sum, count) => sum + count, 0),
        median: num(stats?.median),
        counts,
    };
}

export interface LadderPhoto {
    uuid: string;
    date: string;
    score: number;
    /** Share of the scored pictures with a lower score. */
    below: number;
}

/**
 * `count` pictures at even steps of the overall ranking, from the lowest
 * score to the highest, both ends included.
 */
export async function getOverallLadder(count = 12): Promise<LadderPhoto[]> {
    const [total] = await query<{ n: SqlNumber }>(
        `SELECT CAST(COUNT(score_overall) AS DOUBLE) AS n FROM photos`
    );
    const scored = Number(total?.n ?? 0);
    if (scored === 0) return [];
    const steps = Math.max(1, Math.min(Math.floor(count), scored));
    // Ranks worked out here, as plain integers, then matched in the query.
    const ranks = [
        ...new Set(
            Array.from({ length: steps }, (_, k) =>
                steps === 1 ? scored - 1 : Math.round((k * (scored - 1)) / (steps - 1))
            )
        ),
    ];
    const rows = await query<{ uuid: string; date: string; score: SqlNumber; pos: SqlNumber }>(
        `SELECT uuid, CAST(date AS VARCHAR) AS date, score_overall AS score, pos
         FROM (
             SELECT uuid, date, score_overall,
                    ROW_NUMBER() OVER (ORDER BY score_overall, timestamp, uuid) - 1 AS pos
             FROM photos WHERE score_overall IS NOT NULL
         )
         WHERE pos IN (${ranks.map((rank) => Math.floor(rank)).join(', ')})
         ORDER BY pos`
    );
    return rows.map((row) => ({
        uuid: row.uuid,
        date: row.date,
        score: Number(row.score),
        below: scored > 1 ? Number(row.pos) / (scored - 1) : 0,
    }));
}

export interface ScoredPhoto {
    uuid: string;
    date: string;
    year: number;
    scores: Partial<Record<PhotoScoreId, number>>;
}

/**
 * A fixed set of photos to sort by one score and then another: up to `count`
 * of them, spread evenly through the library in time, out of the photos the
 * app gave an overall score (screenshots left out: few of them are scored).
 */
export async function getScoreSample(
    ids: readonly PhotoScoreId[],
    count = 100
): Promise<ScoredPhoto[]> {
    const columns = ids.map(scoreColumn);
    if (columns.length === 0) return [];
    const n = Math.max(1, Math.floor(count));
    const rows = await query<Record<string, unknown>>(
        `WITH pool AS (
            SELECT uuid, date, timestamp, ${columns.map((c, i) => `${c} AS s${i}`).join(', ')},
                   ROW_NUMBER() OVER (ORDER BY timestamp, uuid) - 1 AS i,
                   COUNT(*) OVER () AS total
            FROM photos
            WHERE kind = 'photo' AND COALESCE(subtype, '') <> 'screenshot'
              AND score_overall IS NOT NULL
         )
         SELECT uuid, CAST(date AS VARCHAR) AS date, CAST(year(date) AS DOUBLE) AS year,
                ${columns.map((_, i) => `s${i}`).join(', ')}
         FROM pool
         WHERE FLOOR(i * CAST(? AS DOUBLE) / total) > FLOOR((i - 1) * CAST(? AS DOUBLE) / total)
         ORDER BY timestamp, uuid`,
        [n, n]
    );
    return rows.map((row) => {
        const scores: ScoredPhoto['scores'] = {};
        ids.forEach((id, i) => {
            const value = num(row[`s${i}`] as SqlNumber);
            if (value != null) scores[id] = value;
        });
        return {
            uuid: String(row.uuid),
            date: String(row.date),
            year: Number(row.year),
            scores,
        };
    });
}

/** Which of the given scores the library carries at all. */
export async function getScoresPresent(ids: readonly PhotoScoreId[]): Promise<PhotoScoreId[]> {
    if (ids.length === 0) return [];
    const [row] = await query<Record<string, SqlNumber>>(
        `SELECT ${ids.map((id, i) => `CAST(COUNT(${scoreColumn(id)}) AS DOUBLE) AS n${i}`).join(', ')} FROM photos`
    );
    return ids.filter((_, i) => Number(row?.[`n${i}`] ?? 0) > 0);
}
