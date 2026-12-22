import { query } from '#lib/data/db/index.ts';
import {
    FACE_ATTRIBUTES,
    type FaceAttributeId,
    type PhotoScoreId,
    type PhotoSubtype,
} from '#lib/types/photos.ts';
import { tableWithin, type DateRange, type DayAmount } from './common';
import { attributeColumn, byId, hasFaces, listSql, scoreColumn } from './photoColumns';

/**
 * The reads behind the photos guide: the library as a whole, one picture's
 * stored row, and what the Photos app keeps without showing it — view counts,
 * burst frames, faces and the guesses about them, scores.
 */

const ATTRIBUTE_IDS = FACE_ATTRIBUTES.map(({ id }) => id);

/** `photo_faces`, only the faces in pictures taken in the range when there is one. */
function facesWithin(dateRange?: DateRange): string {
    const photos = tableWithin('photos', dateRange);
    if (photos === 'photos') return 'photo_faces';
    return `(SELECT f.* FROM photo_faces f SEMI JOIN ${photos}
        ON photos.source = f.source AND photos.uuid = f.asset) AS photo_faces`;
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

export async function getPhotoGuideSummary(dateRange?: DateRange): Promise<PhotoGuideSummary> {
    const [row] = await query<PhotoGuideSummary>(`
        SELECT
            COUNT(*) FILTER (WHERE kind = 'photo') AS photos,
            COUNT(*) FILTER (WHERE kind = 'video') AS videos,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date
        FROM ${tableWithin('photos', dateRange)}
    `);
    return row;
}

/** Pictures per day, photos and videos together. */
export async function getPhotoDays(): Promise<DayAmount[]> {
    return query<DayAmount>(`
        SELECT CAST(date AS VARCHAR) AS date, COUNT(*) AS value
        FROM photos
        GROUP BY date
        ORDER BY date
    `);
}

// --- One picture --------------------------------------------------------------

/** The scores the guide prints in a picture's row. */
const ROW_SCORES = ['overall', 'curation', 'pleasant_composition', 'failure'] as const;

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
    const [row] = await query<Omit<StoredPhotoRow, 'scores'> & { scores: (number | null)[] }>(
        `SELECT uuid, strftime(timestamp, '%Y-%m-%d %H:%M:%S') AS timestamp,
                utc_offset_min AS utc_offset_minutes, kind, subtype, lat, lon, favorite, views, shares, faces,
                ${listSql(ROW_SCORES.map(scoreColumn))} AS scores
         FROM photos WHERE uuid = ? LIMIT 1`,
        [uuid]
    );
    return row ? { ...row, scores: byId(ROW_SCORES, row.scores) } : null;
}

/** The picture the app scores highest overall; any picture when none is scored. */
export async function getTopPhotoUuid(dateRange?: DateRange): Promise<string | null> {
    const [row] = await query<{ uuid: string }>(`
        SELECT uuid FROM ${tableWithin('photos', dateRange)}
        ORDER BY score_overall DESC NULLS LAST, timestamp, uuid
        LIMIT 1
    `);
    return row.uuid ?? null;
}

/** Any photo (not a video), picked at random. */
export async function getRandomPhotoUuid(dateRange?: DateRange): Promise<string | null> {
    const [row] = await query<{ uuid: string }>(`
        SELECT uuid FROM ${tableWithin('photos', dateRange)} WHERE kind = 'photo' ORDER BY random() LIMIT 1
    `);
    return row.uuid ?? null;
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

export async function getOpened(limit = 30, dateRange?: DateRange): Promise<OpenedCounts> {
    const photos = tableWithin('photos', dateRange);
    const [counts] = await query<{ counted: number; never: number }>(`
        SELECT COUNT(views) AS counted, COUNT(*) FILTER (WHERE views = 0) AS never
        FROM ${photos}
    `);
    const top = await query<OpenedPhoto>(
        `SELECT uuid, CAST(date AS VARCHAR) AS date, kind, views
         FROM ${photos} WHERE views > 0
         ORDER BY views DESC, timestamp, uuid LIMIT ?`,
        [Math.max(1, Math.floor(limit))]
    );
    return { ...counts, top };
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
}

export async function getFaceSummary(dateRange?: DateRange): Promise<FaceSummary | null> {
    if (!(await hasFaces())) return null;
    const [row] = await query<FaceSummary>(`
        SELECT COUNT(*) AS faces,
               COUNT(DISTINCT asset) AS pictures,
               COUNT(DISTINCT person_key) AS people,
               COUNT(DISTINCT person_key) FILTER (WHERE person IS NOT NULL) AS named
        FROM ${facesWithin(dateRange)}
    `);
    return row;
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
export async function getFaceCard(
    pick: 'top' | 'random' = 'top',
    dateRange?: DateRange
): Promise<FaceCard | null> {
    if (!(await hasFaces())) return null;
    const where = `(${ANALYSED_SQL}) AND f.center_x IS NOT NULL AND f.size > 0`;
    const choose =
        pick === 'top'
            ? `JOIN (
                   SELECT person_key FROM ${facesWithin(dateRange)} WHERE person_key IS NOT NULL
                   GROUP BY person_key ORDER BY COUNT(*) DESC, person_key LIMIT 1
               ) top USING (person_key)
               WHERE ${where}
               ORDER BY f.key_face DESC, f.size DESC, f.uuid`
            : `WHERE ${where} ORDER BY random()`;
    const [row] = await query<
        Omit<FaceCard, 'attributes' | 'personFaces' | 'personAges' | 'personGenders'> & {
            guesses: (number | null)[];
        }
    >(
        `SELECT f.uuid, f.asset, CAST(p.date AS VARCHAR) AS date, f.center_x, f.center_y, f.size,
                f.person_key, f.person,
                ${listSql(ATTRIBUTE_IDS.map((id) => `f.${attributeColumn(id)}`))} AS guesses
         FROM photo_faces f JOIN ${tableWithin('photos', dateRange, 'p')} ON p.source = f.source AND p.uuid = f.asset
         ${choose}
         LIMIT 1`
    );
    if (!row) return null;
    // The rest of the person's faces, or this one alone when it was not grouped.
    const [person] = await query<Pick<FaceCard, 'personFaces' | 'personAges' | 'personGenders'>>(
        `SELECT COUNT(*) AS person_faces,
                COUNT(DISTINCT ${attributeColumn('age')}) AS person_ages,
                COUNT(DISTINCT ${attributeColumn('gender')}) AS person_genders
         FROM ${facesWithin(dateRange)} WHERE ${row.personKey ? 'person_key' : 'uuid'} = ?`,
        [row.personKey ?? row.uuid]
    );
    const { guesses, ...face } = row;
    return { ...face, attributes: byId(ATTRIBUTE_IDS, guesses), ...person };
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
export async function getOverallSpread(bins = 40, dateRange?: DateRange): Promise<ScoreSpread> {
    const n = Math.max(1, Math.floor(bins));
    const rows = await query<{ bin: number; pictures: number }>(
        `SELECT CAST(LEAST(GREATEST(FLOOR(score_overall * ?), 0), ? - 1) AS INTEGER) AS bin,
                COUNT(*) AS pictures
         FROM ${tableWithin('photos', dateRange)} WHERE score_overall IS NOT NULL
         GROUP BY ALL`,
        [n, n]
    );
    const counts = Array.from({ length: n }, () => 0);
    for (const row of rows) counts[row.bin] += row.pictures;
    const [stats] = await query<{ median: number | null }>(
        `SELECT quantile_cont(score_overall, 0.5) AS median FROM ${tableWithin('photos', dateRange)} WHERE score_overall IS NOT NULL`
    );
    return {
        scored: counts.reduce((sum, count) => sum + count, 0),
        median: stats.median,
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
export async function getOverallLadder(count = 12, dateRange?: DateRange): Promise<LadderPhoto[]> {
    const [total] = await query<{ n: number }>(
        `SELECT COUNT(score_overall) AS n FROM ${tableWithin('photos', dateRange)}`
    );
    const scored = total.n;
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
    const rows = await query<{ uuid: string; date: string; score: number; pos: number }>(
        `SELECT uuid, CAST(date AS VARCHAR) AS date, score_overall AS score, pos
         FROM (
             SELECT uuid, date, score_overall,
                    ROW_NUMBER() OVER (ORDER BY score_overall, timestamp, uuid) - 1 AS pos
             FROM ${tableWithin('photos', dateRange)} WHERE score_overall IS NOT NULL
         )
         WHERE pos IN (${ranks.map((rank) => Math.floor(rank)).join(', ')})
         ORDER BY pos`
    );
    return rows.map((row) => ({
        uuid: row.uuid,
        date: row.date,
        score: row.score,
        below: scored > 1 ? row.pos / (scored - 1) : 0,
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
    count = 100,
    dateRange?: DateRange
): Promise<ScoredPhoto[]> {
    if (ids.length === 0) return [];
    const n = Math.max(1, Math.floor(count));
    const rows = await query<Omit<ScoredPhoto, 'scores'> & { scores: (number | null)[] }>(
        `WITH pool AS (
            SELECT uuid, date, timestamp, ${listSql(ids.map(scoreColumn))} AS scores,
                   ROW_NUMBER() OVER (ORDER BY timestamp, uuid) - 1 AS i,
                   COUNT(*) OVER () AS total
            FROM ${tableWithin('photos', dateRange)}
            WHERE kind = 'photo' AND COALESCE(subtype, '') <> 'screenshot'
              AND score_overall IS NOT NULL
         )
         SELECT uuid, CAST(date AS VARCHAR) AS date, year(date) AS year, scores
         FROM pool
         WHERE FLOOR(i * CAST(? AS DOUBLE) / total) > FLOOR((i - 1) * CAST(? AS DOUBLE) / total)
         ORDER BY timestamp, uuid`,
        [n, n]
    );
    return rows.map((row) => ({ ...row, scores: byId(ids, row.scores) }));
}

/** Which of the given scores the library carries at all. */
export async function getScoresPresent(
    ids: readonly PhotoScoreId[],
    dateRange?: DateRange
): Promise<PhotoScoreId[]> {
    if (ids.length === 0) return [];
    const [{ counts }] = await query<{ counts: number[] }>(
        `SELECT ${listSql(ids.map((id) => `COUNT(${scoreColumn(id)})`))} AS counts
         FROM ${tableWithin('photos', dateRange)}`
    );
    return ids.filter((_, i) => counts[i] > 0);
}
