import type { HealthReading } from '#lib/types/health.ts';
import { defineTable } from './table';

/**
 * What a watch measured besides steps. A Garmin export writes about three monitoring
 * files a day over the same window, so the same reading arrives several times.
 */
export const HEALTH_READINGS_TABLE = defineTable<HealthReading>()({
    table: 'health_readings',
    key: ['source', 'timestamp', 'metric'],
    columns: {
        source: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        metric: 'VARCHAR',
        value: 'DOUBLE',
    },
});
