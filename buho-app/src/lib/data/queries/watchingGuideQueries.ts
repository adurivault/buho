import { TIME_POINT_SQL } from './points';
import type { TimePoint } from '#lib/visualizations/constellation.ts';
import { query } from '#lib/data/db/index.ts';
import type { DeviceFamily, WatchingSource } from '#lib/types/watching.ts';
import {
    slotsWithin,
    tableWithin,
    type DateRange,
    type DayAmount,
    type WeekHourCell,
} from './common';

/**
 * The watching guides' questions about `viewings`: what the export adds up to,
 * one day of it, the episodes watched one after the other, and the years.
 *
 * There is one guide per service, and each question reads that service's rows
 * only.
 */

const MINUTES_SQL = 'CAST(COALESCE(SUM(seconds_watched), 0) / 60 AS DOUBLE)';

export interface WatchingSummary {
    viewings: number;
    minutes: number;
    series: number;
    films: number;
    episodes: number;
    profiles: number;
    /** Started with nobody pressing play. */
    autoplayed: number;
    /** Titles started again after being left, whatever the reason. */
    resumed: number;
}

export async function getWatchingSummary(
    source: WatchingSource,
    dateRange?: DateRange
): Promise<WatchingSummary> {
    const [summary] = await query<WatchingSummary>(
        `
        SELECT
            COUNT(*) AS viewings,
            ${MINUTES_SQL} AS minutes,
            COUNT(DISTINCT show_title) FILTER (WHERE kind = 'series') AS series,
            COUNT(DISTINCT show_title) FILTER (WHERE kind = 'film') AS films,
            COUNT(DISTINCT title) FILTER (WHERE kind = 'series') AS episodes,
            COUNT(DISTINCT profile) AS profiles,
            COUNT(*) FILTER (WHERE autoplayed) AS autoplayed,
            COUNT(*) - COUNT(DISTINCT (profile, title)) AS resumed
        FROM ${tableWithin('viewings', dateRange)}
        WHERE source = ?`,
        [source]
    );
    return summary;
}

/** Minutes watched on each day with any. */
export async function getWatchingDays(source: WatchingSource): Promise<DayAmount[]> {
    return query<DayAmount>(
        `
        SELECT CAST(date AS VARCHAR) AS date, ${MINUTES_SQL} AS value
        FROM viewings
        WHERE source = ?
        GROUP BY date
        ORDER BY date`,
        [source]
    );
}

/** A sitting, as its row in the export has it. */
export interface DayViewing {
    /** 'YYYY-MM-DD HH:MM:SS', on the reader's clock. */
    at: string;
    /** Minutes after midnight. */
    start: number;
    seconds: number;
    profile: string;
    title: string;
    show: string;
    season: string | null;
    episode: string | null;
    episodeNumber: number | null;
    device: string | null;
    country: string | null;
    autoplayed: boolean | null;
}

export async function getDayViewings(source: WatchingSource, date: string): Promise<DayViewing[]> {
    return query<DayViewing>(
        `SELECT
            CAST(timestamp AS VARCHAR) AS at,
            CAST((epoch(timestamp) - epoch(date)) / 60.0 AS DOUBLE) AS start,
            seconds_watched AS seconds,
            profile, title, show_title AS "show", season, episode,
            episode_number, device, country, autoplayed
         FROM viewings
         WHERE source = ? AND date = CAST(? AS DATE)
         ORDER BY timestamp, profile`,
        [source, date]
    );
}

/** What adds up under a name: a device, a profile. */
export interface NamedMinutes {
    name: string;
    minutes: number;
}

export interface WatchingPlaces {
    devices: (NamedMinutes & { name: DeviceFamily })[];
    profiles: NamedMinutes[];
}

export async function getWatchingPlaces(
    source: WatchingSource,
    dateRange?: DateRange
): Promise<WatchingPlaces> {
    const by = <T extends NamedMinutes>(column: 'device_family' | 'profile') =>
        query<T>(
            `
            SELECT ${column} AS name, ${MINUTES_SQL} AS minutes
            FROM ${tableWithin('viewings', dateRange)}
            WHERE source = ?
            GROUP BY ${column}
            ORDER BY minutes DESC, name`,
            [source]
        );
    const [devices, profiles] = await Promise.all([
        by<WatchingPlaces['devices'][number]>('device_family'),
        by<NamedMinutes>('profile'),
    ]);
    return { devices, profiles };
}

/** Longer than this between two episodes, and the second is another sitting. */
export const RUN_GAP_MINUTES = 15;

/** Episodes of one series watched one after the other. */
export interface Run {
    show: string;
    /** 'YYYY-MM-DD HH:MM:SS' */
    at: string;
    episodes: number;
    minutes: number;
}

/** The runs of at least two episodes, the longest first. */
export async function getRuns(source: WatchingSource, dateRange?: DateRange): Promise<Run[]> {
    return query<Run>(
        `
        WITH steps AS (
            SELECT
                *,
                LAG(show_title) OVER sitting IS DISTINCT FROM show_title
                    OR timestamp > LAG(timestamp + to_seconds(seconds_watched)) OVER sitting
                        + INTERVAL ${RUN_GAP_MINUTES} MINUTE AS opens
            FROM ${tableWithin('viewings', dateRange)}
            WHERE source = ?
            WINDOW sitting AS (PARTITION BY profile ORDER BY timestamp)
        ),
        runs AS (
            SELECT *, COUNT(*) FILTER (WHERE opens) OVER (
                PARTITION BY profile ORDER BY timestamp ROWS UNBOUNDED PRECEDING
            ) AS run
            FROM steps
        )
        SELECT
            ANY_VALUE(show_title) AS "show",
            CAST(MIN(timestamp) AS VARCHAR) AS at,
            CAST(COUNT(DISTINCT title) AS INTEGER) AS episodes,
            ${MINUTES_SQL} AS minutes
        FROM runs
        WHERE kind = 'series'
        GROUP BY profile, run
        HAVING COUNT(DISTINCT title) > 1
        ORDER BY episodes DESC, minutes DESC, MIN(timestamp)`,
        [source]
    );
}

/** One series on one day. */
export interface SeriesDay {
    show: string;
    /** 'YYYY-MM-DD' */
    date: string;
    episodes: number;
    minutes: number;
}

/** The days of the series watched the most, `limit` of them. */
export async function getSeriesDays(
    source: WatchingSource,
    dateRange?: DateRange,
    limit = 14
): Promise<SeriesDay[]> {
    return query<SeriesDay>(
        `WITH series AS (
            SELECT * FROM ${tableWithin('viewings', dateRange)} WHERE source = ? AND kind = 'series'
         ),
         top AS (
            SELECT show_title FROM series
            GROUP BY show_title ORDER BY SUM(seconds_watched) DESC, show_title LIMIT ?
         )
         SELECT
            show_title AS "show",
            CAST(date AS VARCHAR) AS date,
            CAST(COUNT(DISTINCT title) AS INTEGER) AS episodes,
            ${MINUTES_SQL} AS minutes
         FROM series SEMI JOIN top USING (show_title)
         GROUP BY show_title, date
         ORDER BY date, show_title`,
        [source, limit]
    );
}

/** What each month was worth to each series, in minutes. */
export interface ShowMonth {
    name: string;
    /** First day of the month, 'YYYY-MM-DD'. */
    month: string;
    value: number;
}

export async function getShowMonths(
    source: WatchingSource,
    dateRange?: DateRange
): Promise<ShowMonth[]> {
    return query<ShowMonth>(
        `
        SELECT
            show_title AS name,
            CAST(CAST(date_trunc('month', viewings.date) AS DATE) AS VARCHAR) AS month,
            ${MINUTES_SQL} AS value
        FROM ${tableWithin('viewings', dateRange)}
        WHERE source = ? AND kind = 'series'
        GROUP BY ALL
        ORDER BY month, value DESC, name`,
        [source]
    );
}

/** Minutes watched in each hour of the week, an evening shared between the hours it ran through. */
export async function getWatchingWeek(
    source: WatchingSource,
    dateRange?: DateRange
): Promise<WeekHourCell[]> {
    const stretches = `
        SELECT timestamp AS opens, timestamp + to_seconds(seconds_watched) AS closes
        FROM ${tableWithin('viewings', dateRange)}
        WHERE source = ?`;
    return query<WeekHourCell>(
        `
        SELECT
            DAYOFWEEK(timestamp) AS dow,
            HOUR(timestamp) AS hour,
            CAST(SUM(lasted) AS DOUBLE) AS value
        FROM ${slotsWithin(stretches, 60)}
        GROUP BY ALL
        ORDER BY dow, hour`,
        [source]
    );
}

export interface ViewingPoint extends TimePoint {
    show: string;
    episode: string;
    minutes: number;
}

export async function getViewingPoints(
    source: WatchingSource,
    dateRange?: DateRange
): Promise<ViewingPoint[]> {
    return query<ViewingPoint>(
        `
        SELECT
            ${TIME_POINT_SQL},
            show_title AS "show",
            CONCAT_WS(' · ', season, episode) AS episode,
            CAST(seconds_watched / 60.0 AS DOUBLE) AS minutes
        FROM ${tableWithin('viewings', dateRange)}
        WHERE source = ?
        ORDER BY timestamp`,
        [source]
    );
}
