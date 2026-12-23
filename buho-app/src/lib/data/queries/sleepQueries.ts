import { query } from '#lib/data/db/index.ts';
import { SLEEP_STAGES } from '#lib/types/sleep.ts';
import { SLOT_MINUTES, type HealthSlot } from './healthQueries';

/** The nights, for the exploratory health page. */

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

/**
 * The stage at the start of every slot of every night, as its place in
 * `SLEEP_STAGES`: a stage is one or another, so a slot holds the one it opens in
 * where a reading would be averaged.
 */
export async function getSleepSlots(): Promise<HealthSlot[]> {
    return query<HealthSlot>(`
        WITH slots AS (
            SELECT
                ${STAGE_SQL} AS stage,
                UNNEST(generate_series(
                    time_bucket(INTERVAL ${SLOT_MINUTES} MINUTE, timestamp + INTERVAL ${SLOT_MINUTES} MINUTE
                        - INTERVAL 1 SECOND),
                    end_timestamp - INTERVAL 1 SECOND,
                    INTERVAL ${SLOT_MINUTES} MINUTE
                )) AS opens
            FROM sleep
        )
        SELECT
            epoch_ms(DATE(opens)::TIMESTAMP) AS x,
            CAST(FLOOR((hour(opens) * 60 + minute(opens)) / ${SLOT_MINUTES}) AS INTEGER) AS slot,
            CAST(MIN(stage) AS DOUBLE) AS value
        FROM slots
        GROUP BY 1, 2
        ORDER BY 1
    `);
}
