import { query } from '#lib/data/db/index.ts';
import { tableWithin, type DateRange, type SqlNumber, type SqlText } from './common';

/**
 * The health guide's questions about `health_readings`: what each signal adds
 * up to and how often the watch wrote it, one day of readings, and how the
 * stress scores fall into Garmin's own bands.
 *
 * The grid of every day reads `getHealthSlots`, shared with the Explorer.
 */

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
    /** Days with at least one reading. */
    days: number;
    /** Days from the first reading's to the last's, both counted. */
    spanDays: number;
    firstDate: string | null;
    lastDate: string | null;
}

const EMPTY_SUMMARY: HealthSummary = {
    signals: [],
    days: 0,
    spanDays: 0,
    firstDate: null,
    lastDate: null,
};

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
        )
        SELECT
            metric,
            CAST(COUNT(*) AS INTEGER) AS readings,
            CAST(MEDIAN(value) AS DOUBLE) AS median,
            CAST(MEDIAN(gap) FILTER (WHERE gap > 0 AND gap < 3600) AS DOUBLE) AS every_seconds
        FROM gaps
        GROUP BY metric
    `;
    const span = `
        SELECT
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(COALESCE(date_diff('day', MIN(date), MAX(date)) + 1, 0) AS INTEGER) AS span_days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date
        FROM ${tableWithin('health_readings', dateRange)}
    `;
    try {
        const [signalRows, [row]] = await Promise.all([
            query<{
                metric: SqlText;
                readings: SqlNumber;
                median: SqlNumber;
                everySeconds: SqlNumber;
            }>(signals),
            query<{
                days: SqlNumber;
                spanDays: SqlNumber;
                firstDate: SqlText;
                lastDate: SqlText;
            }>(span),
        ]);
        return {
            signals: signalRows.map((signal) => ({
                metric: signal.metric ?? '',
                readings: Number(signal.readings ?? 0),
                median: Number(signal.median ?? 0),
                everySeconds: signal.everySeconds == null ? null : Number(signal.everySeconds),
            })),
            days: Number(row?.days ?? 0),
            spanDays: Number(row?.spanDays ?? 0),
            firstDate: row?.firstDate ?? null,
            lastDate: row?.lastDate ?? null,
        };
    } catch (error) {
        console.error('Error fetching the health summary:', error);
        return EMPTY_SUMMARY;
    }
}

export interface HealthDay {
    /** `YYYY-MM-DD`. */
    date: string;
    readings: number;
}

/** The days with at least one reading, in order, with how many. */
export async function getHealthDays(): Promise<HealthDay[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(COUNT(*) AS INTEGER) AS readings
        FROM health_readings
        WHERE date IS NOT NULL
        GROUP BY date
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; readings: SqlNumber }>(sql);
        return rows.map((row) => ({ date: row.date, readings: Number(row.readings ?? 0) }));
    } catch (error) {
        console.error('Error fetching the health days:', error);
        return [];
    }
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
        WHERE date = CAST(? AS DATE)
        ORDER BY timestamp
    `;
    try {
        const rows = await query<{ metric: SqlText; minute: SqlNumber; value: SqlNumber }>(sql, [
            date,
        ]);
        return rows.map((row) => ({
            metric: row.metric ?? '',
            minute: Number(row.minute ?? 0),
            value: Number(row.value ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the day of readings:', error);
        return [];
    }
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
        WHERE metric = 'heart_rate' AND value > 0
    `;
    try {
        const [row] = await query<{
            high: SqlNumber;
            highAt: SqlText;
            low: SqlNumber;
            lowAt: SqlText;
        }>(sql);
        if (!row || row.high == null || row.low == null || !row.highAt || !row.lowAt) return null;
        return {
            high: Number(row.high),
            highAt: row.highAt,
            low: Number(row.low),
            lowAt: row.lowAt,
        };
    } catch (error) {
        console.error('Error fetching the heart rate extremes:', error);
        return null;
    }
}
