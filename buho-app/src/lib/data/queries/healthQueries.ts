import { query } from '#lib/data/db/index.ts';
import { type DateRange, tableWithin, whereClause } from './common';

/**
 * Reads of `health_readings`, for the exploratory health page.
 *
 * Nothing here is filtered or cross-filtered: the point of the page is to find
 * out what three years of readings look like, which means showing them before
 * deciding what they are for.
 */

export interface HealthMetricSummary {
    metric: string;
    readings: number;
    firstDay: string;
    lastDay: string;
    low: number;
    median: number;
    high: number;
    /**
     * The far end of the tail — the 99.5th percentile.
     *
     * What the colour ramp runs on to past p95, so that an effort is not one more
     * red among others. A percentile rather than the maximum, so one mis-read beat
     * cannot own the whole top of the scale.
     */
    peak: number;
}

/**
 * What the table actually holds — the page builds its controls from this.
 *
 * @param source one export's readings only, by its catalog id.
 */
export async function getHealthMetrics(
    dateRange?: DateRange,
    source?: string
): Promise<HealthMetricSummary[]> {
    const sql = `
        SELECT
            metric,
            COUNT(*) as readings,
            CAST(MIN(DATE(timestamp)) AS VARCHAR) as firstDay,
            CAST(MAX(DATE(timestamp)) AS VARCHAR) as lastDay,
            CAST(quantile_cont(value, 0.05) AS DOUBLE) as low,
            CAST(quantile_cont(value, 0.5) AS DOUBLE) as median,
            CAST(quantile_cont(value, 0.95) AS DOUBLE) as high,
            CAST(quantile_cont(value, 0.995) AS DOUBLE) as peak
        FROM ${tableWithin('health_readings', dateRange)}
        ${source ? 'WHERE source = ?' : ''}
        GROUP BY metric
    `;

    return query<HealthMetricSummary>(sql, source ? [source] : []);
}

/**
 * Minutes per slot — the grid's vertical resolution.
 *
 * Five puts 288 rows on a day, finer than a panel has pixels for, and keeps the
 * whole export at a few hundred thousand cells. A reading a minute over three
 * years is four million; averaging into slots in SQL is what makes the page
 * open at all, and at this resolution nothing visible is lost.
 */
export const SLOT_MINUTES = 5;

export interface HealthSlot {
    /** Epoch ms of the local day — one column of the grid. */
    x: number;
    /**
     * Index of the slot within the day — one row.
     *
     * An integer, and never an hour to be converted back: a fractional hour is
     * not exactly representable, so 8:10 came back from `× 60` as 489.99999 and
     * floored onto the row above. Seven slots of 288 landed one row early and
     * their own row stayed empty for every day of the export.
     */
    slot: number;
    value: number;
}

/**
 * One averaged reading per (day, slot), ready to be laid out as an image.
 *
 * @param dateRange the days to read, all of them when absent.
 * @param source one export's readings only, by its catalog id.
 */
export async function getHealthSlots(
    metric: string,
    dateRange?: DateRange,
    source?: string
): Promise<HealthSlot[]> {
    const sql = `
        SELECT
            epoch_ms(DATE(timestamp)::TIMESTAMP) as x,
            CAST(FLOOR((hour(timestamp) * 60 + minute(timestamp)) / ${SLOT_MINUTES}) AS INTEGER) as slot,
            CAST(AVG(value) AS DOUBLE) as value
        FROM health_readings
        ${whereClause(source ? ['metric = ?', 'source = ?'] : ['metric = ?'], 'date', dateRange)}
        GROUP BY 1, 2
        ORDER BY 1
    `;

    return query<HealthSlot>(sql, source ? [metric, source] : [metric]);
}
