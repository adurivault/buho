import { query } from '#lib/data/db/index.ts';
import { tableWithin, type DateRange, type SqlNumber, type SqlText } from './common';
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
    /** Days with at least one window. */
    days: number;
    /** Days from the first window's to the last's, both counted. */
    spanDays: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Typical window between two writes while moving, and while barely. */
    movingSpanSeconds: number | null;
    restingSpanSeconds: number | null;
    /** Other exports that wrote steps, by id: `apple-health`. */
    otherSources: string[];
}

const EMPTY_SUMMARY: StepsSummary = {
    packets: 0,
    steps: 0,
    runningSteps: 0,
    activeSeconds: 0,
    distanceMeters: 0,
    days: 0,
    spanDays: 0,
    firstDate: null,
    lastDate: null,
    movingSpanSeconds: null,
    restingSpanSeconds: null,
    otherSources: [],
};

/**
 * What the watch counted. A window counts as moving when it was active for at
 * least half its length, the way a walk fills its quarter-hour and a desk does
 * not.
 */
export async function getStepsSummary(dateRange?: DateRange): Promise<StepsSummary> {
    const totals = `
        SELECT
            CAST(COUNT(*) AS INTEGER) AS packets,
            CAST(COALESCE(SUM(steps), 0) AS BIGINT) AS steps,
            CAST(COALESCE(SUM(running_steps), 0) AS BIGINT) AS running_steps,
            CAST(COALESCE(SUM(active_seconds), 0) AS DOUBLE) AS active_seconds,
            CAST(COALESCE(SUM(distance_meters), 0) AS DOUBLE) AS distance_meters,
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(COALESCE(date_diff('day', MIN(date), MAX(date)) + 1, 0) AS INTEGER) AS span_days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(MEDIAN(span_seconds) FILTER (WHERE active_seconds >= span_seconds / 2) AS DOUBLE)
                AS moving_span_seconds,
            CAST(MEDIAN(span_seconds) FILTER (WHERE active_seconds < span_seconds / 2) AS DOUBLE)
                AS resting_span_seconds
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN}
    `;
    const others = `
        SELECT DISTINCT source FROM ${tableWithin('step_packets', dateRange)} WHERE NOT (${GARMIN}) ORDER BY source
    `;
    try {
        const [[row], otherRows] = await Promise.all([
            query<{
                packets: SqlNumber;
                steps: SqlNumber;
                runningSteps: SqlNumber;
                activeSeconds: SqlNumber;
                distanceMeters: SqlNumber;
                days: SqlNumber;
                spanDays: SqlNumber;
                firstDate: SqlText;
                lastDate: SqlText;
                movingSpanSeconds: SqlNumber;
                restingSpanSeconds: SqlNumber;
            }>(totals),
            query<{ source: SqlText }>(others),
        ]);
        if (!row) return EMPTY_SUMMARY;
        return {
            packets: Number(row.packets ?? 0),
            steps: Number(row.steps ?? 0),
            runningSteps: Number(row.runningSteps ?? 0),
            activeSeconds: Number(row.activeSeconds ?? 0),
            distanceMeters: Number(row.distanceMeters ?? 0),
            days: Number(row.days ?? 0),
            spanDays: Number(row.spanDays ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            movingSpanSeconds: row.movingSpanSeconds == null ? null : Number(row.movingSpanSeconds),
            restingSpanSeconds:
                row.restingSpanSeconds == null ? null : Number(row.restingSpanSeconds),
            otherSources: otherRows.flatMap((other) => (other.source ? [other.source] : [])),
        };
    } catch (error) {
        console.error('Error fetching the steps summary:', error);
        return EMPTY_SUMMARY;
    }
}

export interface StepDay {
    /** `YYYY-MM-DD`. */
    date: string;
    steps: number;
}

/** Steps per day, for the day picker and the year strips. */
export async function getStepDays(): Promise<StepDay[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(SUM(steps) AS INTEGER) AS steps
        FROM step_packets
        WHERE ${GARMIN} AND date IS NOT NULL
        GROUP BY date
        HAVING SUM(steps) > 0
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; steps: SqlNumber }>(sql);
        return rows.map((row) => ({ date: row.date, steps: Number(row.steps ?? 0) }));
    } catch (error) {
        console.error('Error fetching the step days:', error);
        return [];
    }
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
    try {
        const rows = await query<{
            start: SqlNumber;
            finish: SqlNumber;
            steps: SqlNumber;
            runningSteps: SqlNumber;
            activeSeconds: SqlNumber;
        }>(sql, [date]);
        return rows.map((row) => ({
            start: Number(row.start ?? 0),
            end: Number(row.finish ?? 0),
            steps: Number(row.steps ?? 0),
            runningSteps: Number(row.runningSteps ?? 0),
            activeSeconds: Number(row.activeSeconds ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the day of steps:', error);
        return [];
    }
}

export interface StepPoint {
    /** The day, epoch milliseconds at midnight UTC. */
    x: number;
    /** Fractional hour the window closed at. */
    y: number;
    matched: true;
    metadata: Record<string, unknown>;
}

/** Every packet as a dot, by day and time of day, carrying its steps. */
export async function getStepPoints(dateRange?: DateRange): Promise<StepPoint[]> {
    const sql = `
        SELECT
            CAST(epoch(DATE(timestamp)) * 1000 AS BIGINT) AS x,
            CAST(hour(timestamp) + minute(timestamp) / 60.0 + second(timestamp) / 3600.0 AS DOUBLE)
                AS y,
            CAST(timestamp AS VARCHAR) AS at,
            CAST(start_timestamp AS VARCHAR) AS started,
            CAST(steps AS INTEGER) AS steps,
            CAST(COALESCE(running_steps, 0) AS INTEGER) AS running_steps
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN} AND timestamp IS NOT NULL AND steps > 0
        ORDER BY timestamp
    `;
    try {
        const rows = await query<{
            x: SqlNumber;
            y: SqlNumber;
            at: string;
            started: SqlText;
            steps: SqlNumber;
            runningSteps: SqlNumber;
        }>(sql);
        return rows.map((row) => ({
            x: Number(row.x),
            y: Number(row.y),
            matched: true,
            metadata: {
                at: row.at,
                started: row.started ?? row.at,
                steps: Number(row.steps ?? 0),
                runningSteps: Number(row.runningSteps ?? 0),
            },
        }));
    } catch (error) {
        console.error('Error fetching the step points:', error);
        return [];
    }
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
    try {
        const rows = await query<{ band: SqlNumber; steps: SqlNumber; runningSteps: SqlNumber }>(
            sql
        );
        return rows.map((row) => ({
            band: Number(row.band),
            steps: Number(row.steps ?? 0),
            runningSteps: Number(row.runningSteps ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the cadence bands:', error);
        return [];
    }
}

export interface StepWeekHour {
    /** 0 is Sunday, as DuckDB's `dayofweek` counts. */
    dow: number;
    hour: number;
    steps: number;
}

/**
 * The watch's steps by weekday and hour. A window's steps count in the hour of
 * its middle: the file says no more about when inside it they fell.
 */
export async function getStepWeekHours(dateRange?: DateRange): Promise<StepWeekHour[]> {
    const middle = `(COALESCE(start_timestamp, timestamp)
        + to_seconds(CAST((epoch(timestamp) - epoch(COALESCE(start_timestamp, timestamp))) / 2 AS BIGINT)))`;
    const sql = `
        SELECT
            CAST(dayofweek(${middle}) AS INTEGER) AS dow,
            CAST(hour(${middle}) AS INTEGER) AS hour,
            CAST(SUM(steps) AS BIGINT) AS steps
        FROM ${tableWithin('step_packets', dateRange)}
        WHERE ${GARMIN} AND timestamp IS NOT NULL AND steps > 0
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    try {
        const rows = await query<{ dow: SqlNumber; hour: SqlNumber; steps: SqlNumber }>(sql);
        return rows.map((row) => ({
            dow: Number(row.dow),
            hour: Number(row.hour),
            steps: Number(row.steps ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the steps by weekday and hour:', error);
        return [];
    }
}
