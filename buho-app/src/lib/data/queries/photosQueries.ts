import { query, validateIdentifier } from '#lib/data/db/index.ts';
import { PHOTO_SCORES, type PhotoScoreId } from '#lib/types/photos.ts';
import type { SqlNumber, SqlText } from './common';

/**
 * Reads of `photos`, for the photos explorer.
 *
 * Nothing here is filtered or cross-filtered yet: this first explorer shows
 * what a library holds — when, who, and how Photos scored it — so what the
 * module is for can be decided by looking at real libraries.
 */

export interface PhotosSummary {
    total: number;
    videos: number;
    firstDay: string | null;
    lastDay: string | null;
    located: number;
    favorites: number;
    withPeople: number;
    screenshots: number;
    selfies: number;
}

export async function getPhotosSummary(): Promise<PhotosSummary> {
    const rows = await query<Record<string, SqlNumber | SqlText>>(`
        SELECT
            CAST(COUNT(*) AS DOUBLE) AS total,
            CAST(COUNT(*) FILTER (WHERE kind = 'video') AS DOUBLE) AS videos,
            CAST(MIN(date) AS VARCHAR) AS first_day,
            CAST(MAX(date) AS VARCHAR) AS last_day,
            CAST(COUNT(*) FILTER (WHERE lat IS NOT NULL) AS DOUBLE) AS located,
            CAST(COUNT(*) FILTER (WHERE favorite) AS DOUBLE) AS favorites,
            CAST(COUNT(*) FILTER (WHERE len(people) > 0) AS DOUBLE) AS with_people,
            CAST(COUNT(*) FILTER (WHERE subtype = 'screenshot') AS DOUBLE) AS screenshots,
            CAST(COUNT(*) FILTER (WHERE selfie) AS DOUBLE) AS selfies
        FROM photos
    `);
    const row = rows[0] ?? {};
    return {
        total: Number(row.total) || 0,
        videos: Number(row.videos) || 0,
        firstDay: row.firstDay == null ? null : String(row.firstDay),
        lastDay: row.lastDay == null ? null : String(row.lastDay),
        located: Number(row.located) || 0,
        favorites: Number(row.favorites) || 0,
        withPeople: Number(row.withPeople) || 0,
        screenshots: Number(row.screenshots) || 0,
        selfies: Number(row.selfies) || 0,
    };
}

export interface MonthCount {
    /** 'YYYY-MM' */
    month: string;
    photos: number;
    videos: number;
}

/** Photos and videos taken each month, every month between the first and the last. */
export async function getPhotosPerMonth(): Promise<MonthCount[]> {
    const rows = await query<{ month: SqlText; photos: SqlNumber; videos: SqlNumber }>(`
        WITH bounds AS (
            SELECT date_trunc('month', MIN(date)) AS first, date_trunc('month', MAX(date)) AS last
            FROM photos
        ),
        months AS (
            SELECT CAST(m AS DATE) AS month
            FROM bounds, range(bounds.first, bounds.last + INTERVAL 1 MONTH, INTERVAL 1 MONTH) t(m)
        ),
        counts AS (
            SELECT
                CAST(date_trunc('month', date) AS DATE) AS month,
                COUNT(*) FILTER (WHERE kind = 'photo') AS photos,
                COUNT(*) FILTER (WHERE kind = 'video') AS videos
            FROM photos
            GROUP BY 1
        )
        SELECT
            strftime(months.month, '%Y-%m') AS month,
            CAST(COALESCE(counts.photos, 0) AS DOUBLE) AS photos,
            CAST(COALESCE(counts.videos, 0) AS DOUBLE) AS videos
        FROM months LEFT JOIN counts USING (month)
        ORDER BY months.month
    `);
    return rows.map((row) => ({
        month: String(row.month),
        photos: Number(row.photos) || 0,
        videos: Number(row.videos) || 0,
    }));
}

export interface HourWeekdayCell {
    /** 0 = Monday … 6 = Sunday. */
    weekday: number;
    hour: number;
    count: number;
}

/** When in the week photos are taken, by the clock where each was taken. */
export async function getPhotosByHourWeekday(): Promise<HourWeekdayCell[]> {
    const rows = await query<{ weekday: SqlNumber; hour: SqlNumber; count: SqlNumber }>(`
        SELECT
            CAST(isodow(timestamp) - 1 AS INTEGER) AS weekday,
            CAST(hour(timestamp) AS INTEGER) AS hour,
            CAST(COUNT(*) AS DOUBLE) AS count
        FROM photos
        GROUP BY 1, 2
    `);
    return rows.map((row) => ({
        weekday: Number(row.weekday),
        hour: Number(row.hour),
        count: Number(row.count) || 0,
    }));
}

export interface PersonCount {
    name: string;
    photos: number;
    firstDay: string;
    lastDay: string;
}

/** The people named in the most photos. */
export async function getTopPeople(limit = 20): Promise<PersonCount[]> {
    const rows = await query<{
        name: SqlText;
        photos: SqlNumber;
        firstDay: SqlText;
        lastDay: SqlText;
    }>(
        `
        SELECT
            name,
            CAST(COUNT(*) AS DOUBLE) AS photos,
            CAST(MIN(date) AS VARCHAR) AS first_day,
            CAST(MAX(date) AS VARCHAR) AS last_day
        FROM (SELECT UNNEST(people) AS name, date FROM photos)
        GROUP BY name
        ORDER BY photos DESC, name
        LIMIT ?
    `,
        [limit]
    );
    return rows.map((row) => ({
        name: String(row.name),
        photos: Number(row.photos) || 0,
        firstDay: String(row.firstDay),
        lastDay: String(row.lastDay),
    }));
}

export interface ScoreAvailability {
    id: PhotoScoreId;
    label: string;
    /** Photos carrying this score. */
    scored: number;
}

/** The scores this library actually carries — the explorer offers only those. */
export async function getScoreAvailability(): Promise<ScoreAvailability[]> {
    // Aliased by position: `query` camel-cases column names, and `s3` has
    // nothing to camel-case.
    const counts = PHOTO_SCORES.map(
        ({ id }, i) => `CAST(COUNT(score_${id}) AS DOUBLE) AS s${i}`
    ).join(', ');
    const rows = await query<Record<string, SqlNumber>>(`SELECT ${counts} FROM photos`);
    const row = rows[0] ?? {};
    return PHOTO_SCORES.map(({ id, label }, i) => ({
        id,
        label,
        scored: Number(row[`s${i}`]) || 0,
    })).filter((score) => score.scored > 0);
}

export interface MonthScore {
    month: string;
    scored: number;
    low: number;
    median: number;
    high: number;
}

/** One score month by month: its median, and the middle half of the photos around it. */
export async function getScoreByMonth(score: PhotoScoreId): Promise<MonthScore[]> {
    if (!PHOTO_SCORES.some(({ id }) => id === score)) throw new Error(`Unknown score "${score}"`);
    const column = `score_${score}`;
    validateIdentifier(column, 'column');
    const rows = await query<{
        month: SqlText;
        scored: SqlNumber;
        low: SqlNumber;
        median: SqlNumber;
        high: SqlNumber;
    }>(`
        SELECT
            strftime(date_trunc('month', date), '%Y-%m') AS month,
            CAST(COUNT(${column}) AS DOUBLE) AS scored,
            CAST(quantile_cont(${column}, 0.25) AS DOUBLE) AS low,
            CAST(quantile_cont(${column}, 0.5) AS DOUBLE) AS median,
            CAST(quantile_cont(${column}, 0.75) AS DOUBLE) AS high
        FROM photos
        WHERE ${column} IS NOT NULL
        GROUP BY 1
        ORDER BY 1
    `);
    return rows.map((row) => ({
        month: String(row.month),
        scored: Number(row.scored) || 0,
        low: Number(row.low) || 0,
        median: Number(row.median) || 0,
        high: Number(row.high) || 0,
    }));
}
