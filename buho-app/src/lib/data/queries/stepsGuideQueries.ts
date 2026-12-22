import { TIME_POINT_SQL } from './points';
import type { TimePoint } from '#lib/visualizations/constellation.ts';
import { query } from '#lib/data/db/index.ts';
import { tableWithin, type DateRange, type DayAmount, type WeekHourCell } from './common';
import { CADENCE_BANDS } from './stepsQueries';

/**
 * The steps guide's questions about `step_packets`: what a Garmin watch's
 * counters add up to, one day of them, the weekday and hour of the steps,
 * every day, and how fast the steps came.
 *
 * Every query reads the watch's own packets. The guide explains the counters a
 * Garmin writes, and a phone's step windows never went through them; read
 * here, the watch's packets are also whole, before any hour goes to a phone
 * worn instead.
 */

const GARMIN = `source = 'garmin'`;

export interface StepsSummary {
    /** How many times the watch's counters moved, as packets. */
    packets: number;
    steps: number;
    runningSteps: number;
    activeSeconds: number;
    distanceMeters: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Typical window between two writes while moving, and while barely. */
    movingSpanSeconds: number | null;
    restingSpanSeconds: number | null;
}

/**
 * What the watch counted. A window counts as moving when it was active for at
 * least half its length, the way a walk fills its quarter-hour and a desk does
 * not.
 */
export async function getStepsSummary(dateRange?: DateRange): Promise<StepsSummary> {
    const sql = `
        SELECT
            COUNT(*) AS packets,
            CAST(COALESCE(SUM(steps), 0) AS BIGINT) AS steps,
            CAST(COALESCE(SUM(running_steps), 0) AS BIGINT) AS running_steps,
            CAST(COALESCE(SUM(active_seconds), 0) AS DOUBLE) AS active_seconds,
            CAST(COALESCE(SUM(distance_meters), 0) AS DOUBLE) AS distance_meters,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(MEDIAN(span_seconds) FILTER (WHERE active_seconds >= span_seconds / 2) AS DOUBLE)
                AS moving_span_seconds,
            CAST(MEDIAN(span_seconds) FILTER (WHERE active_seconds < span_seconds / 2) AS DOUBLE)
                AS resting_span_seconds
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN}
    `;
    const [row] = await query<StepsSummary>(sql);
    return row;
}

/** Steps per day, for the day picker and the year strips. */
export async function getStepDays(): Promise<DayAmount[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(SUM(steps) AS INTEGER) AS value
        FROM step_packets
        WHERE ${GARMIN}
        GROUP BY date
        HAVING SUM(steps) > 0
        ORDER BY date
    `;
    return query<DayAmount>(sql);
}

export interface DayPacket {
    /** Minutes after midnight the window opened and closed. */
    start: number;
    end: number;
    steps: number;
    runningSteps: number;
    activeSeconds: number;
}

/** One day's packets, in order. A window that opened the day before starts at midnight. */
export async function getDayPackets(date: string): Promise<DayPacket[]> {
    const sql = `
        SELECT
            CAST(CASE WHEN DATE(start_timestamp) < DATE(timestamp) THEN 0
                ELSE hour(start_timestamp) * 60 + minute(start_timestamp) + second(start_timestamp) / 60.0
            END AS DOUBLE) AS start,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS finish,
            CAST(steps AS INTEGER) AS steps,
            CAST(COALESCE(running_steps, 0) AS INTEGER) AS running_steps,
            CAST(COALESCE(active_seconds, 0) AS DOUBLE) AS active_seconds
        FROM step_packets
        WHERE ${GARMIN} AND date = CAST(? AS DATE) AND steps > 0
        ORDER BY timestamp
    `;
    const rows = await query<{
        start: number;
        finish: number;
        steps: number;
        runningSteps: number;
        activeSeconds: number;
    }>(sql, [date]);
    return rows.map((row) => ({
        start: row.start,
        end: row.finish,
        steps: row.steps,
        runningSteps: row.runningSteps,
        activeSeconds: row.activeSeconds,
    }));
}

/** A packet, at the moment its window closed. */
export interface StepPoint extends TimePoint {
    /** Wall-clock time the window opened. */
    started: string;
    steps: number;
    runningSteps: number;
}

/** Every packet as a dot, by day and time of day, carrying its steps. */
export async function getStepPoints(dateRange?: DateRange): Promise<StepPoint[]> {
    return query<StepPoint>(`
        SELECT
            ${TIME_POINT_SQL},
            CAST(start_timestamp AS VARCHAR) AS started,
            steps,
            COALESCE(running_steps, 0) AS running_steps
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN} AND steps > 0
        ORDER BY timestamp
    `);
}

export interface CadenceCount {
    /** Index into `CADENCE_BANDS`. */
    band: number;
    steps: number;
    runningSteps: number;
}

/** Steps by how fast they came: steps per minute of movement, in the Explorer's bands. */
export async function getCadenceBands(dateRange?: DateRange): Promise<CadenceCount[]> {
    const finite = CADENCE_BANDS.filter((band) => Number.isFinite(band.max));
    const sql = `
        SELECT
            CAST(CASE ${finite.map((band, index) => `WHEN cadence_spm < ${band.max} THEN ${index}`).join(' ')}
                ELSE ${CADENCE_BANDS.length - 1} END AS INTEGER) AS band,
            CAST(SUM(steps) AS INTEGER) AS steps,
            CAST(COALESCE(SUM(running_steps), 0) AS INTEGER) AS running_steps
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN} AND cadence_spm IS NOT NULL AND steps > 0
        GROUP BY 1
        ORDER BY 1
    `;
    return query<CadenceCount>(sql);
}

/**
 * The watch's steps by weekday and hour. A window's steps count in the hour of
 * its middle: the file says no more about when inside it they fell.
 */
export async function getStepWeekHours(dateRange?: DateRange): Promise<WeekHourCell[]> {
    const middle = `(COALESCE(start_timestamp, timestamp)
        + to_seconds(CAST((epoch(timestamp) - epoch(COALESCE(start_timestamp, timestamp))) / 2 AS BIGINT)))`;
    const sql = `
        SELECT
            CAST(dayofweek(${middle}) AS INTEGER) AS dow,
            CAST(hour(${middle}) AS INTEGER) AS hour,
            CAST(SUM(steps) AS BIGINT) AS value
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN} AND steps > 0
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    return query<WeekHourCell>(sql);
}
