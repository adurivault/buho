import { query } from '#lib/data/db/index.ts';
import { tableWithin, type DateRange, type DayAmount } from './common';

/**
 * The health guide's questions about `health_readings`: what each signal adds
 * up to and how often the watch wrote it, one day of readings, and how the
 * stress scores fall into Garmin's own bands.
 *
 * The grid of every day reads `getHealthSlots`, shared with the Explorer.
 */

/** The guide is about a Garmin's readings, whoever else's are in the table. */
const GARMIN = `source = 'garmin'`;

export interface SignalSummary {
    /** As stored: heart_rate, stress, respiration. */
    metric: string;
    readings: number;
    median: number;
    /** Typical time between two readings, gaps of an hour or more left out. */
    everySeconds: number | null;
}

export interface HealthSummary {
    signals: SignalSummary[];
    firstDate: string | null;
    lastDate: string | null;
}

/**
 * Each signal's count, median and rhythm. The rhythm is the median gap between
 * consecutive readings, so a night off the wrist does not stretch it.
 */
export async function getHealthSummary(dateRange?: DateRange): Promise<HealthSummary> {
    const signals = `
        WITH gaps AS (
            SELECT
                metric,
                value,
                epoch(timestamp) - epoch(LAG(timestamp) OVER (PARTITION BY metric ORDER BY timestamp))
                    AS gap
            FROM ${tableWithin('health_readings', dateRange)}
            WHERE ${GARMIN}
        )
        SELECT
            metric,
            COUNT(*) AS readings,
            CAST(MEDIAN(value) AS DOUBLE) AS median,
            CAST(MEDIAN(gap) FILTER (WHERE gap > 0 AND gap < 3600) AS DOUBLE) AS every_seconds
        FROM gaps
        GROUP BY metric
    `;
    const span = `
        SELECT
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date
        FROM ${tableWithin('health_readings', dateRange)}
        WHERE ${GARMIN}
    `;
    const [signalRows, [row]] = await Promise.all([
        query<{
            metric: string | null;
            readings: number;
            median: number;
            everySeconds: number | null;
        }>(signals),
        query<Omit<HealthSummary, 'signals'>>(span),
    ]);
    return {
        ...row,
        signals: signalRows.map((signal) => ({
            metric: signal.metric ?? '',
            readings: signal.readings,
            median: signal.median,
            everySeconds: signal.everySeconds,
        })),
    };
}

/** The days with at least one reading, in order, with how many. */
export async function getHealthDays(): Promise<DayAmount[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, COUNT(*) AS value
        FROM health_readings
        WHERE ${GARMIN}
        GROUP BY date
        ORDER BY date
    `;
    return query<DayAmount>(sql);
}

export interface DayReading {
    metric: string;
    /** Minutes after midnight. */
    minute: number;
    value: number;
}

/** One day's readings, every signal, in order. */
export async function getDayReadings(date: string): Promise<DayReading[]> {
    const sql = `
        SELECT
            metric,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            CAST(value AS DOUBLE) AS value
        FROM health_readings
        WHERE ${GARMIN} AND date = CAST(? AS DATE)
        ORDER BY timestamp
    `;
    const rows = await query<{
        metric: string | null;
        minute: number;
        value: number;
    }>(sql, [date]);
    return rows.map((row) => ({
        metric: row.metric ?? '',
        minute: row.minute,
        value: row.value,
    }));
}

export interface HeartExtremes {
    high: number;
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`. */
    highAt: string;
    low: number;
    lowAt: string;
}

/** The highest and the lowest heart rate in the export, each with when it was read. */
export async function getHeartExtremes(dateRange?: DateRange): Promise<HeartExtremes | null> {
    const sql = `
        SELECT
            CAST(MAX(value) AS DOUBLE) AS high,
            CAST(ARG_MAX(timestamp, value) AS VARCHAR) AS high_at,
            CAST(MIN(value) AS DOUBLE) AS low,
            CAST(ARG_MIN(timestamp, value) AS VARCHAR) AS low_at
        FROM ${tableWithin('health_readings', dateRange)}
        WHERE ${GARMIN} AND metric = 'heart_rate' AND value > 0
    `;
    const [row] = await query<HeartExtremes>(sql);
    if (!row || row.high == null || row.low == null || !row.highAt || !row.lowAt) return null;
    return row;
}
