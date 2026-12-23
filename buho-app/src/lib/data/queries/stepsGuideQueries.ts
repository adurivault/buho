import { query, tableExists } from '#lib/data/db/index.ts';
import type { GaitMetric } from '#lib/types/steps.ts';
import { tableWithin, type DateRange, type DayAmount, type WeekHourCell } from './common';
import { CADENCE_BANDS } from './stepsQueries';

/**
 * The steps guides' questions about `step_packets`: what a recorder's windows
 * add up to, one day of them, the weekday and hour of the steps, every day, and
 * how fast the steps came; then how a phone says you walk.
 *
 * Every query reads one recorder's own packets. A Garmin guide explains the
 * watch's counters, and a phone's step windows never went through them; read
 * here, each one's packets are also whole, before any hour goes to another
 * recorder.
 */

/** The recorders a guide is written for. */
export type StepSource = 'garmin' | 'apple-health';

/** The packets of one recorder; its id goes in as the query's first value. */
const OF_SOURCE = 'source = ?';

export interface StepsSummary {
    /** How many windows were counted, as packets. */
    packets: number;
    steps: number;
    runningSteps: number;
    activeSeconds: number;
    distanceMeters: number;
    firstDate: string | null;
    lastDate: string | null;
    /** The typical window, whatever happened in it. */
    spanSeconds: number | null;
    /** The same while moving, and while barely; null where no one timed the movement. */
    movingSpanSeconds: number | null;
    restingSpanSeconds: number | null;
}

/**
 * What the recorder counted. A window counts as moving when it was active for at
 * least half its length, the way a walk fills its quarter-hour and a desk does
 * not.
 */
export async function getStepsSummary(
    source: StepSource,
    dateRange?: DateRange
): Promise<StepsSummary> {
    const sql = `
        SELECT
            COUNT(*) AS packets,
            CAST(COALESCE(SUM(steps), 0) AS BIGINT) AS steps,
            CAST(COALESCE(SUM(running_steps), 0) AS BIGINT) AS running_steps,
            CAST(COALESCE(SUM(active_seconds), 0) AS DOUBLE) AS active_seconds,
            CAST(COALESCE(SUM(distance_meters), 0) AS DOUBLE) AS distance_meters,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(MEDIAN(span_seconds) AS DOUBLE) AS span_seconds,
            CAST(MEDIAN(span_seconds) FILTER (WHERE active_seconds >= span_seconds / 2) AS DOUBLE)
                AS moving_span_seconds,
            CAST(MEDIAN(span_seconds) FILTER (WHERE active_seconds < span_seconds / 2) AS DOUBLE)
                AS resting_span_seconds
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${OF_SOURCE}
    `;
    const [row] = await query<StepsSummary>(sql, [source]);
    return row;
}

/** Steps per day, for the day picker and the year strips. */
export async function getStepDays(source: StepSource): Promise<DayAmount[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(SUM(steps) AS INTEGER) AS value
        FROM step_packets
        WHERE ${OF_SOURCE}
        GROUP BY date
        HAVING SUM(steps) > 0
        ORDER BY date
    `;
    return query<DayAmount>(sql, [source]);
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
export async function getDayPackets(source: StepSource, date: string): Promise<DayPacket[]> {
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
        WHERE ${OF_SOURCE} AND date = CAST(? AS DATE) AND steps > 0
        ORDER BY timestamp
    `;
    const rows = await query<{
        start: number;
        finish: number;
        steps: number;
        runningSteps: number;
        activeSeconds: number;
    }>(sql, [source, date]);
    return rows.map((row) => ({
        start: row.start,
        end: row.finish,
        steps: row.steps,
        runningSteps: row.runningSteps,
        activeSeconds: row.activeSeconds,
    }));
}

export interface CadenceCount {
    /** Index into `CADENCE_BANDS`. */
    band: number;
    steps: number;
    runningSteps: number;
}

/** Steps by how fast they came: steps per minute of movement, in the Explorer's bands. */
export async function getCadenceBands(
    source: StepSource,
    dateRange?: DateRange
): Promise<CadenceCount[]> {
    const finite = CADENCE_BANDS.filter((band) => Number.isFinite(band.max));
    const sql = `
        SELECT
            CAST(CASE ${finite.map((band, index) => `WHEN cadence_spm < ${band.max} THEN ${index}`).join(' ')}
                ELSE ${CADENCE_BANDS.length - 1} END AS INTEGER) AS band,
            CAST(SUM(steps) AS INTEGER) AS steps,
            CAST(COALESCE(SUM(running_steps), 0) AS INTEGER) AS running_steps
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${OF_SOURCE} AND cadence_spm IS NOT NULL AND steps > 0
        GROUP BY 1
        ORDER BY 1
    `;
    return query<CadenceCount>(sql, [source]);
}

/**
 * The steps by weekday and hour. A window's steps count in the hour of
 * its middle: the file says no more about when inside it they fell.
 */
export async function getStepWeekHours(
    source: StepSource,
    dateRange?: DateRange
): Promise<WeekHourCell[]> {
    const middle = `(COALESCE(start_timestamp, timestamp)
        + to_seconds(CAST((epoch(timestamp) - epoch(COALESCE(start_timestamp, timestamp))) / 2 AS BIGINT)))`;
    const sql = `
        SELECT
            CAST(dayofweek(${middle}) AS INTEGER) AS dow,
            CAST(hour(${middle}) AS INTEGER) AS hour,
            CAST(SUM(steps) AS BIGINT) AS value
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${OF_SOURCE} AND steps > 0
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    return query<WeekHourCell>(sql, [source]);
}

/* --- how a phone says you walk ------------------------------------------------- */

/** What a phone measured of the walks it was carried on, metric by metric. */
export type GaitSummary = Record<GaitMetric, { readings: number; median: number } | undefined>;

export async function getGaitSummary(dateRange?: DateRange): Promise<Partial<GaitSummary>> {
    if (!(await tableExists('gait_readings'))) return {};
    const rows = await query<{ metric: GaitMetric; readings: number; median: number }>(`
        SELECT metric, COUNT(*) AS readings, CAST(MEDIAN(value) AS DOUBLE) AS median
        FROM ${tableWithin('gait_readings', dateRange)}
        GROUP BY metric
    `);
    return Object.fromEntries(rows.map(({ metric, ...rest }) => [metric, rest]));
}

/** The width of a walking-speed bin, in km/h. */
export const SPEED_BIN_KMH = 0.5;

export interface SpeedBin {
    /** Where the bin starts, in km/h. */
    from: number;
    readings: number;
}

/** The walks by how fast they were walked, a reading each, in half kilometres an hour. */
export async function getWalkingSpeeds(dateRange?: DateRange): Promise<SpeedBin[]> {
    if (!(await tableExists('gait_readings'))) return [];
    return query<SpeedBin>(`
        SELECT
            CAST(floor(value / ${SPEED_BIN_KMH}) * ${SPEED_BIN_KMH} AS DOUBLE) AS "from",
            COUNT(*) AS readings
        FROM ${tableWithin('gait_readings', dateRange)}
        WHERE metric = 'walking_speed'
        GROUP BY 1
        ORDER BY 1
    `);
}
