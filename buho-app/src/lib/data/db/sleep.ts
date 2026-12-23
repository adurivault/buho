import type { SleepStretch } from '#lib/types/sleep.ts';
import { defineTable } from './table';

/**
 * Mark the nights another recorder tells better.
 *
 * A watch and a phone both keep the same night, and a Garmin writes its own into
 * Apple Health as well: stacked, every night would be slept twice. Of the nights
 * that overlap, the one that knows the most is kept: its stages before a plain
 * "asleep", and that before a time in bed. Between equals, the longest.
 */
const supersedeSql = (table: string) => `
    UPDATE ${table} SET superseded = better.source IS NOT NULL
    FROM (
        WITH nights AS (
            SELECT
                source,
                night,
                MAX(end_timestamp) AS ended,
                MAX(CASE stage WHEN 'in_bed' THEN 0 WHEN 'awake' THEN 0 WHEN 'asleep' THEN 1 ELSE 2 END)
                    AS detail,
                SUM(slept_minutes) AS slept
            FROM ${table}
            GROUP BY source, night
        )
        SELECT mine.source AS mine, mine.night, FIRST(other.source) AS source
        FROM nights mine
        LEFT JOIN nights other
            ON other.source <> mine.source
            AND other.night < mine.ended
            AND other.ended > mine.night
            AND (other.detail, other.slept, other.source) > (mine.detail, mine.slept, mine.source)
        GROUP BY mine.source, mine.night
    ) better
    WHERE ${table}.source = better.mine AND ${table}.night = better.night
`;

/**
 * Nights, cut into the stretches their recorder told apart. Views read the
 * `sleep` view, which leaves out a night somebody else recorded better.
 */
export const SLEEP_STRETCHES_TABLE = defineTable<SleepStretch>()({
    table: 'sleep_stretches',
    key: ['source', 'timestamp', 'stage'],
    columns: {
        source: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        end_timestamp: 'TIMESTAMP',
        stage: 'VARCHAR',
        night: 'TIMESTAMP',
        slept_minutes: 'DOUBLE',
    },
    derived: { superseded: 'BOOLEAN' },
    afterChange: (table) => [
        supersedeSql(table),
        `CREATE OR REPLACE VIEW sleep AS
         SELECT * FROM ${table} WHERE superseded IS NOT TRUE`,
    ],
});
