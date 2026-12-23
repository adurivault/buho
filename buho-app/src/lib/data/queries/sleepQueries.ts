import type { Night } from '#lib/calendar/nights.ts';
import type { QuarterCell } from '#lib/calendar/clock.ts';
import type { SleepTrack } from '#lib/calendar/timeline.ts';
import { query } from '#lib/data/db/index.ts';
import { SLEEP_STAGES } from '#lib/types/sleep.ts';
import type { DateRange } from './common';
import { SLOT_MINUTES, type HealthSlot } from './healthQueries';

/** The nights: for the health page, and for the pages across modules. */

export interface SleepSummary {
    nights: number;
    firstDay: string;
    lastDay: string;
    /** Minutes asleep on a typical night, null when nothing says more than "in bed". */
    medianSlept: number | null;
    /** The stages there are, as places in `SLEEP_STAGES`. */
    stages: number[];
}

const STAGE_SQL = `CASE stage ${SLEEP_STAGES.map(({ id }, i) => `WHEN '${id}' THEN ${i}`).join(' ')} END`;

/** What the table holds, null when it holds no night at all. */
export async function getSleepSummary(): Promise<SleepSummary | null> {
    const [[totals], stages] = await Promise.all([
        query<Omit<SleepSummary, 'stages'>>(`
            SELECT
                COUNT(*) AS nights,
                CAST(MIN(first_day) AS VARCHAR) AS first_day,
                CAST(MAX(last_day) AS VARCHAR) AS last_day,
                CAST(MEDIAN(slept) FILTER (WHERE slept > 0) AS DOUBLE) AS median_slept
            FROM (
                SELECT
                    MIN(date) AS first_day,
                    MAX(DATE(end_timestamp)) AS last_day,
                    SUM(slept_minutes) AS slept
                FROM sleep
                GROUP BY source, night
            )
        `),
        query<{ stage: number }>(
            `SELECT DISTINCT CAST(${STAGE_SQL} AS INTEGER) AS stage FROM sleep ORDER BY 1`
        ),
    ]);
    if (!totals?.nights) return null;
    return { ...totals, stages: stages.map(({ stage }) => stage) };
}

/** A row for each time a stage was under way as the clock struck a multiple of `minutes`. */
const slotsSql = (minutes: number) => `
    SELECT
        ${STAGE_SQL} AS stage,
        UNNEST(generate_series(
            time_bucket(INTERVAL ${minutes} MINUTE, timestamp + INTERVAL ${minutes} MINUTE
                - INTERVAL 1 SECOND),
            end_timestamp - INTERVAL 1 SECOND,
            INTERVAL ${minutes} MINUTE
        )) AS opens
    FROM sleep
`;

/**
 * The stage at the start of every slot of every night, as its place in
 * `SLEEP_STAGES`: a stage is one or another, so a slot holds the one it opens in
 * where a reading would be averaged.
 */
export async function getSleepSlots(): Promise<HealthSlot[]> {
    return query<HealthSlot>(`
        WITH slots AS (${slotsSql(SLOT_MINUTES)})
        SELECT
            epoch_ms(DATE(opens)::TIMESTAMP) AS x,
            CAST(FLOOR((hour(opens) * 60 + minute(opens)) / ${SLOT_MINUTES}) AS INTEGER) AS slot,
            CAST(MIN(stage) AS DOUBLE) AS value
        FROM slots
        GROUP BY 1, 2
        ORDER BY 1
    `);
}

/**
 * Every night, whole, on the day it ended: those that ended in `range`, or all
 * of them. In the order they ended.
 */
export async function getNights(range?: DateRange): Promise<Night[]> {
    return query<Night>(
        `
        SELECT
            CAST(DATE(ended) AS VARCHAR) AS date,
            CAST((epoch(night) - epoch(DATE(ended))) / 60.0 AS DOUBLE) AS start,
            CAST((epoch(ended) - epoch(DATE(ended))) / 60.0 AS DOUBLE) AS "end",
            CAST(slept AS DOUBLE) AS slept
        FROM (
            SELECT night, MAX(end_timestamp) AS ended, SUM(slept_minutes) AS slept
            FROM sleep
            GROUP BY source, night
        )
        ${range ? 'WHERE DATE(ended) BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)' : ''}
        ORDER BY ended, night
    `,
        range ? [range.startDate, range.endDate] : []
    );
}

/**
 * The stage each quarter-hour of `range` opens in, as its place in
 * `SLEEP_STAGES` counted from one: a value of nought is a quarter-hour with
 * nothing in it, for the clock this is drawn on.
 */
export async function getSleepQuarters(range: DateRange): Promise<QuarterCell[]> {
    return query<QuarterCell>(
        `
        WITH slots AS (${slotsSql(15)})
        SELECT
            CAST(DATE(opens) AS VARCHAR) AS date,
            CAST(FLOOR((hour(opens) * 60 + minute(opens)) / 15) AS INTEGER) AS quarter,
            CAST(MIN(stage) + 1 AS DOUBLE) AS value
        FROM slots
        WHERE DATE(opens) BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)
        GROUP BY 1, 2
        ORDER BY 1, 2
    `,
        [range.startDate, range.endDate]
    );
}

/**
 * The stretches of sleep that touch one day, cut at its two midnights, and the
 * minutes asleep of the nights that ended in it. Null when no night was ever
 * recorded.
 */
export async function getDaySleep(date: string): Promise<SleepTrack | null> {
    const [stretches, nights, [any]] = await Promise.all([
        query<SleepTrack['stretches'][number]>(
            `
            SELECT
                stage,
                CAST(GREATEST(0, (epoch(timestamp) - epoch(CAST($1 AS DATE))) / 60.0) AS DOUBLE)
                    AS start,
                CAST(LEAST(1440, (epoch(end_timestamp) - epoch(CAST($1 AS DATE))) / 60.0) AS DOUBLE)
                    AS "end"
            FROM sleep
            WHERE timestamp < CAST($1 AS DATE) + INTERVAL 1 DAY AND end_timestamp > CAST($1 AS DATE)
            ORDER BY timestamp
        `,
            [date]
        ),
        getNights({ startDate: date, endDate: date }),
        query<{ known: boolean }>('SELECT COUNT(*) > 0 AS known FROM sleep'),
    ]);
    if (!any?.known) return null;
    return { stretches, slept: nights.reduce((sum, night) => sum + night.slept, 0) };
}
