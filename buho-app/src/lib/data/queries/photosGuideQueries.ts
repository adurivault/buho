import { query, validateIdentifier } from '#lib/data/db/index.ts';
import { PHOTO_SCORES, type PhotoScoreId, type PhotoSubtype } from '#lib/types/photos.ts';
import { originSql } from './photosQueries';
import type { SqlNumber, SqlText } from './common';

/**
 * The reads behind the photos guide: the library as a whole, one day of it,
 * one photo's stored row, and the counts its figures are drawn from.
 *
 * Score columns are only spliced in from `PHOTO_SCORES`, each checked by
 * `validateIdentifier` on the way.
 */

const ORIGIN_SQL = originSql();

const num = (value: SqlNumber | undefined): number | null => (value == null ? null : Number(value));

function scoreColumn(id: PhotoScoreId): string {
    if (!PHOTO_SCORES.some((score) => score.id === id)) throw new Error(`Unknown score "${id}"`);
    const column = `score_${id}`;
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

// --- The library --------------------------------------------------------------

export interface PhotoGuideSummary {
    photos: number;
    videos: number;
    /** People's faces Photos detected in them. */
    faces: number;
    /** Days with at least one photo or video. */
    days: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Pictures carrying Photos' overall score. */
    scored: number;
    /** Pictures whose file names no camera. */
    withoutCamera: number;
}

export async function getPhotoGuideSummary(): Promise<PhotoGuideSummary> {
    const [row] = await query<Record<string, SqlNumber | SqlText>>(`
        SELECT
            CAST(COUNT(*) FILTER (WHERE kind = 'photo') AS DOUBLE) AS photos,
            CAST(COUNT(*) FILTER (WHERE kind = 'video') AS DOUBLE) AS videos,
            CAST(COALESCE(SUM(faces), 0) AS DOUBLE) AS faces,
            CAST(COUNT(DISTINCT date) AS DOUBLE) AS days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COUNT(score_overall) AS DOUBLE) AS scored,
            CAST(COUNT(*) FILTER (WHERE NULLIF(TRIM(camera_model), '') IS NULL) AS DOUBLE) AS without_camera
        FROM photos
    `);
    const n = (key: string) => Number(row?.[key] ?? 0);
    return {
        photos: n('photos'),
        videos: n('videos'),
        faces: (await hasFaces()) ? n('faces') : 0,
        days: n('days'),
        firstDate: (row?.firstDate as SqlText) ?? null,
        lastDate: (row?.lastDate as SqlText) ?? null,
        scored: n('scored'),
        withoutCamera: n('withoutCamera'),
    };
}

// --- One day, one photo -------------------------------------------------------

export interface PhotoDay {
    date: string;
    /** Photos and videos taken that day. */
    items: number;
    /** Minutes from its first picture to its last. */
    spanMinutes: number;
}

/** Every day with a photo or a video, in order, with how many. */
export async function getPhotoDays(): Promise<PhotoDay[]> {
    const rows = await query<{ date: string; items: SqlNumber; spanMinutes: SqlNumber }>(`
        SELECT CAST(date AS VARCHAR) AS date, CAST(COUNT(*) AS DOUBLE) AS items,
               CAST((epoch(MAX(timestamp)) - epoch(MIN(timestamp))) / 60 AS DOUBLE) AS span_minutes
        FROM photos WHERE date IS NOT NULL
        GROUP BY date ORDER BY date
    `);
    return rows.map((row) => ({
        date: row.date,
        items: Number(row.items),
        spanMinutes: Number(row.spanMinutes ?? 0),
    }));
}

export interface DayPhoto {
    uuid: string;
    /** "HH:MM:SS", on the clock of the place it was taken. */
    time: string;
    /** Minutes after that day's midnight. */
    minute: number;
    kind: 'photo' | 'video';
    subtype: PhotoSubtype | null;
    durationSeconds: number | null;
    /** Frames its burst shot, when it is the kept frame of one. */
    burstFrames: number | null;
    /** The app that added it, in the Explorer's words. */
    origin: string;
    filename: string | null;
}

export async function getDayPhotos(date: string): Promise<DayPhoto[]> {
    const rows = await query<{
        uuid: string;
        time: string;
        minute: SqlNumber;
        kind: string;
        subtype: SqlText;
        durationS: SqlNumber;
        burstFrames: SqlNumber;
        origin: string;
        filename: SqlText;
    }>(
        `SELECT uuid, strftime(timestamp, '%H:%M:%S') AS time,
                CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE) AS minute,
                kind, subtype, duration_s, burst_frames, ${ORIGIN_SQL} AS origin, filename
         FROM photos WHERE date = CAST(? AS DATE)
         ORDER BY timestamp, uuid`,
        [date]
    );
    return rows.map((row) => ({
        uuid: row.uuid,
        time: row.time,
        minute: Number(row.minute),
        kind: row.kind === 'video' ? 'video' : 'photo',
        subtype: (row.subtype as PhotoSubtype | null) ?? null,
        durationSeconds: num(row.durationS),
        burstFrames: num(row.burstFrames),
        origin: row.origin,
        filename: row.filename,
    }));
}

/** The scores the guide prints in a photo's row. */
export const ROW_SCORES = ['overall', 'pleasant_composition', 'failure'] as const;

/** One photo as Buho stored it: what the guide puts back into the library's columns. */
export interface StoredPhotoRow {
    uuid: string;
    /** "YYYY-MM-DD HH:MM:SS", local to where it was taken. */
    timestamp: string;
    utcOffsetMinutes: number | null;
    kind: 'photo' | 'video';
    subtype: PhotoSubtype | null;
    filename: string | null;
    width: number | null;
    height: number | null;
    lat: number | null;
    lon: number | null;
    favorite: boolean;
    selfie: boolean;
    burst: boolean;
    burstFrames: number | null;
    durationSeconds: number | null;
    cameraMake: string | null;
    cameraModel: string | null;
    lens: string | null;
    importedByApp: string | null;
    importedByName: string | null;
    views: number | null;
    scores: Partial<Record<(typeof ROW_SCORES)[number], number>>;
}

export async function getStoredPhotoRow(uuid: string): Promise<StoredPhotoRow | null> {
    const [row] = await query<Record<string, unknown>>(
        `SELECT uuid, CAST(timestamp AS VARCHAR) AS timestamp, utc_offset_min, kind, subtype,
                filename, width, height, lat, lon, favorite, selfie, burst, burst_frames,
                duration_s, camera_make, camera_model, lens, imported_by_app, imported_by_name,
                views, ${ROW_SCORES.map((id, i) => `${scoreColumn(id)} AS s${i}`).join(', ')}
         FROM photos WHERE uuid = ? LIMIT 1`,
        [uuid]
    );
    if (!row) return null;
    const text = (value: unknown) => (value == null ? null : String(value));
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
        subtype: (text(row.subtype) as PhotoSubtype | null) ?? null,
        filename: text(row.filename),
        width: number(row.width),
        height: number(row.height),
        lat: number(row.lat),
        lon: number(row.lon),
        favorite: !!row.favorite,
        selfie: !!row.selfie,
        burst: !!row.burst,
        burstFrames: number(row.burstFrames),
        durationSeconds: number(row.durationS),
        cameraMake: text(row.cameraMake),
        cameraModel: text(row.cameraModel),
        lens: text(row.lens),
        importedByApp: text(row.importedByApp),
        importedByName: text(row.importedByName),
        views: number(row.views),
        scores,
    };
}

// --- Zooming out --------------------------------------------------------------

export interface OriginMonth {
    /** "YYYY-MM". */
    month: string;
    origin: string;
    items: number;
}

/** How many pictures each app added, month by month. */
export async function getOriginsByMonth(): Promise<OriginMonth[]> {
    const rows = await query<{ month: string; origin: string; items: SqlNumber }>(`
        SELECT strftime(date, '%Y-%m') AS month, ${ORIGIN_SQL} AS origin,
               CAST(COUNT(*) AS DOUBLE) AS items
        FROM photos WHERE date IS NOT NULL
        GROUP BY ALL ORDER BY month, origin
    `);
    return rows.map((row) => ({ month: row.month, origin: row.origin, items: Number(row.items) }));
}

export interface CameraMonth {
    camera: string;
    month: string;
    items: number;
}

/** How many pictures each camera took, month by month, where the file names one. */
export async function getCamerasByMonth(): Promise<CameraMonth[]> {
    const rows = await query<{ camera: string; month: string; items: SqlNumber }>(`
        SELECT TRIM(camera_model) AS camera, strftime(date, '%Y-%m') AS month,
               CAST(COUNT(*) AS DOUBLE) AS items
        FROM photos
        WHERE date IS NOT NULL AND NULLIF(TRIM(camera_model), '') IS NOT NULL
        GROUP BY ALL ORDER BY month, camera
    `);
    return rows.map((row) => ({ camera: row.camera, month: row.month, items: Number(row.items) }));
}

export interface BurstShot {
    /** The kept frame, the one the library shows. */
    uuid: string;
    date: string;
    time: string;
    /** Frames shot, the kept one included. */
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

export interface OpenedPhoto {
    uuid: string;
    date: string;
    kind: 'photo' | 'video';
    views: number;
}

export interface OpenedCounts {
    /** Pictures Photos keeps a count for. */
    counted: number;
    /** Of those, the ones never opened. */
    never: number;
    /** Opens, all pictures together. */
    opens: number;
    /** The most opened, most first. */
    top: OpenedPhoto[];
}

export async function getOpened(limit = 30): Promise<OpenedCounts> {
    const [counts] = await query<{ counted: SqlNumber; never: SqlNumber; opens: SqlNumber }>(`
        SELECT CAST(COUNT(views) AS DOUBLE) AS counted,
               CAST(COUNT(*) FILTER (WHERE views = 0) AS DOUBLE) AS never,
               CAST(COALESCE(SUM(views), 0) AS DOUBLE) AS opens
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
        opens: Number(counts?.opens ?? 0),
        top: top.map((row) => ({
            uuid: row.uuid,
            date: row.date,
            kind: row.kind === 'video' ? 'video' : 'photo',
            views: Number(row.views),
        })),
    };
}

export interface ScoredPhoto {
    uuid: string;
    date: string;
    year: number;
    scores: Partial<Record<PhotoScoreId, number>>;
}

/**
 * A fixed set of photos to rank by one score and then another: up to `count`
 * of them, spread evenly through the library in time, out of the photos Photos
 * gave an overall score (screenshots left out: Photos scores few of them).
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
