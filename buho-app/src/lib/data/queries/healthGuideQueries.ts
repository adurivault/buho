import { query } from '#lib/data/db/index.ts';
import type { SleepStage } from '#lib/types/sleep.ts';
import { tableWithin, type DateRange, type DayAmount } from './common';

/**
 * The health guides' questions: what each signal adds up to and how often it was
 * written, one day of readings, what the nights are made of, and one of them.
 *
 * A guide is about one export, so each reads its rows only, the nights another
 * recorder tells better included: hence `sleep_stretches` and not the `sleep` view.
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
    firstDate: string | null;
    lastDate: string | null;
}

/**
 * Each signal's count, median and rhythm. The rhythm is the median gap between
 * consecutive readings, so a night off the wrist does not stretch it.
 */
export async function getHealthSummary(
    source: string,
    dateRange?: DateRange
): Promise<HealthSummary> {
    const signals = `
        WITH gaps AS (
            SELECT
                metric,
                value,
                epoch(timestamp) - epoch(LAG(timestamp) OVER (PARTITION BY metric ORDER BY timestamp))
                    AS gap
            FROM ${tableWithin('health_readings', dateRange)}
            WHERE source = ?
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
        WHERE source = ?
    `;
    const [signalRows, [row]] = await Promise.all([
        query<{
            metric: string | null;
            readings: number;
            median: number;
            everySeconds: number | null;
        }>(signals, [source]),
        query<Omit<HealthSummary, 'signals'>>(span, [source]),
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

/**
 * The days with anything on them, in order, with how many readings. A night is one
 * more, on the day it ended: a phone with no watch has nothing else.
 */
export async function getHealthDays(source: string): Promise<DayAmount[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, COUNT(*) AS value
        FROM (
            SELECT date FROM health_readings WHERE source = $1
            UNION ALL
            SELECT DATE(MAX(end_timestamp)) FROM sleep_stretches WHERE source = $1 GROUP BY night
        )
        GROUP BY date
        ORDER BY date
    `;
    return query<DayAmount>(sql, [source]);
}

export interface DayReading {
    metric: string;
    /** Minutes after midnight. */
    minute: number;
    value: number;
}

/** One day's readings, every signal, in order. */
export async function getDayReadings(source: string, date: string): Promise<DayReading[]> {
    const sql = `
        SELECT
            metric,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            CAST(value AS DOUBLE) AS value
        FROM health_readings
        WHERE source = ? AND date = CAST(? AS DATE)
        ORDER BY timestamp
    `;
    const rows = await query<{
        metric: string | null;
        minute: number;
        value: number;
    }>(sql, [source, date]);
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
export async function getHeartExtremes(
    source: string,
    dateRange?: DateRange
): Promise<HeartExtremes | null> {
    const sql = `
        SELECT
            CAST(MAX(value) AS DOUBLE) AS high,
            CAST(ARG_MAX(timestamp, value) AS VARCHAR) AS high_at,
            CAST(MIN(value) AS DOUBLE) AS low,
            CAST(ARG_MIN(timestamp, value) AS VARCHAR) AS low_at
        FROM ${tableWithin('health_readings', dateRange)}
        WHERE source = ? AND metric = 'heart_rate' AND value > 0
    `;
    const [row] = await query<HeartExtremes>(sql, [source]);
    if (!row || row.high == null || row.low == null || !row.highAt || !row.lowAt) return null;
    return row;
}

export interface NightsSummary {
    nights: number;
    /** Minutes asleep on a typical night, null when nothing says more than "in bed". */
    medianSlept: number | null;
    /** Minutes in each stage, over all of them. */
    stages: { stage: SleepStage; minutes: number }[];
}

/** What the export's nights add up to. */
export async function getNightsSummary(
    source: string,
    dateRange?: DateRange
): Promise<NightsSummary> {
    const from = tableWithin('sleep_stretches', dateRange);
    const [[totals], stages] = await Promise.all([
        query<Omit<NightsSummary, 'stages'>>(
            `
            SELECT
                COUNT(*) AS nights,
                CAST(MEDIAN(slept) FILTER (WHERE slept > 0) AS DOUBLE) AS median_slept
            FROM (
                SELECT SUM(slept_minutes) AS slept
                FROM ${from}
                WHERE source = ?
                GROUP BY night
            )
        `,
            [source]
        ),
        query<NightsSummary['stages'][number]>(
            `
            SELECT
                stage,
                CAST(SUM(epoch(end_timestamp) - epoch(timestamp)) / 60.0 AS DOUBLE) AS minutes
            FROM ${from}
            WHERE source = ?
            GROUP BY stage
            ORDER BY stage
        `,
            [source]
        ),
    ]);
    return { ...totals, stages };
}

/** One night, in minutes from the midnight of the day it ended on: below zero the evening before. */
export interface NightDetail {
    start: number;
    end: number;
    stretches: { stage: SleepStage; start: number; end: number }[];
    /** The heart rate variability read over it, in milliseconds. */
    variability: { minute: number; value: number }[];
}

/** The longest night that ended on a day, or none. */
export async function getNightEnding(source: string, date: string): Promise<NightDetail[]> {
    const sinceMidnight = (instant: string) =>
        `CAST((epoch(${instant}) - epoch(CAST($2 AS DATE))) / 60.0 AS DOUBLE)`;
    const night = `
        WITH night AS (
            SELECT night AS began, MAX(end_timestamp) AS ended
            FROM sleep_stretches
            WHERE source = $1
            GROUP BY night
            HAVING DATE(MAX(end_timestamp)) = CAST($2 AS DATE)
            ORDER BY MAX(end_timestamp) - night DESC
            LIMIT 1
        )
    `;
    const [stretches, variability] = await Promise.all([
        query<NightDetail['stretches'][number]>(
            `
            ${night}
            SELECT
                stage,
                ${sinceMidnight('timestamp')} AS start,
                ${sinceMidnight('end_timestamp')} AS "end"
            FROM sleep_stretches, night
            WHERE source = $1 AND sleep_stretches.night = began
            ORDER BY timestamp
        `,
            [source, date]
        ),
        query<NightDetail['variability'][number]>(
            `
            ${night}
            SELECT ${sinceMidnight('timestamp')} AS minute, CAST(value AS DOUBLE) AS value
            FROM health_readings, night
            WHERE source = $1 AND metric = 'hrv_rmssd' AND timestamp BETWEEN began AND ended
            ORDER BY timestamp
        `,
            [source, date]
        ),
    ]);
    if (stretches.length === 0) return [];
    return [
        {
            start: stretches[0].start,
            end: Math.max(...stretches.map(({ end }) => end)),
            stretches,
            variability,
        },
    ];
}
