import type { GaitReading, StepPacket } from '#lib/types/steps.ts';
import { stepRankSql } from '../sources/recorders';
import { defineTable } from './table';

/**
 * Mark every packet that ends in an hour another recorder holds.
 *
 * A phone in a pocket and a watch on a wrist count the same walk twice. The rule
 * is hour by hour: an hour the watch was worn — it measured a pulse — is the
 * watch's; an hour it sat on its charger goes to the phone, if the phone counted
 * anything. Two simpler rules were tried on three years of both and miss:
 * "whichever counted more" keeps the larger of two noisy readings every hour and
 * comes out a fifth too long, "the watch whenever it recorded" loses a third of
 * the steps on the days it was barely worn.
 *
 * Each recorder stakes a claim on the hours it saw, strongest first:
 *  - 2, worn: every hour a window with a pulse in it touches — a watch at rest
 *    writes one packet in two hours, and the hour in the middle is still worn;
 *  - 1, cannot tell: the hour a phone's window closes in;
 *  - 0, off the body: the hour a watch's pulseless window closes in.
 * The strongest claim holds the hour, ties going to the better recorder.
 */
function supersedeSql(table: string): string {
    return `
        UPDATE ${table} SET superseded = ${table}.source <> held.source
        FROM (
            SELECT hour, FIRST(source ORDER BY claim DESC, rank, source) AS source
            FROM (
                SELECT hour, source, MAX(claim) AS claim, ${stepRankSql()} AS rank
                FROM (
                    SELECT
                        unnest(generate_series(
                            date_trunc('hour', COALESCE(start_timestamp, timestamp)),
                            date_trunc('hour', timestamp),
                            INTERVAL 1 HOUR
                        )) AS hour,
                        source,
                        2 AS claim
                    FROM ${table}
                    WHERE worn
                    UNION ALL
                    SELECT
                        date_trunc('hour', timestamp) AS hour,
                        source,
                        CASE WHEN worn IS NULL THEN 1 WHEN worn THEN 2 ELSE 0 END AS claim
                    FROM ${table}
                )
                GROUP BY hour, source
            )
            GROUP BY hour
        ) held
        WHERE date_trunc('hour', ${table}.timestamp) = held.hour
    `;
}

/**
 * Step counts, one packet per window a recorder closed. A packet is everything
 * one recorder wrote at one instant. Views read the `steps` view, which leaves
 * out what another recorder holds.
 */
export const STEP_PACKETS_TABLE = defineTable<StepPacket>()({
    table: 'step_packets',
    key: ['source', 'timestamp'],
    columns: {
        source: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        start_timestamp: 'TIMESTAMP',
        steps: 'INTEGER',
        active_seconds: 'DOUBLE',
        span_seconds: 'DOUBLE',
        distance_meters: 'DOUBLE',
        calories: 'DOUBLE',
        cadence_spm: 'DOUBLE',
        intensity: 'INTEGER',
        running_steps: 'INTEGER',
        running_active_seconds: 'DOUBLE',
        worn: 'BOOLEAN',
    },
    derived: { superseded: 'BOOLEAN', step_id: 'INTEGER' },
    rowId: 'step_id',
    afterChange: (table) => [
        supersedeSql(table),
        `CREATE OR REPLACE VIEW steps AS
         SELECT * FROM ${table} WHERE superseded IS NOT TRUE`,
    ],
});

/**
 * How a phone's walks were walked: one walk yields a speed, a step length and
 * the rest at the same instant.
 */
export const GAIT_READINGS_TABLE = defineTable<GaitReading>()({
    table: 'gait_readings',
    key: ['source', 'timestamp', 'metric'],
    columns: {
        source: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        metric: 'VARCHAR',
        value: 'DOUBLE',
    },
});
