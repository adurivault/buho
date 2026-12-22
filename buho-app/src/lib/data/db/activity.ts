import type { ActivityRow } from '#lib/types/googleActivity.ts';
import { defineTable } from './table';

/**
 * Google "My Activity", every service in one table: the whole export shares a
 * schema, and only the meaning of `label` changes from one to the next.
 *
 * Takeout logs some background pings several times within one second, so two
 * identical actions in the same second count as one.
 */
export const GOOGLE_ACTIVITY_TABLE = defineTable<ActivityRow>()({
    table: 'google_activity',
    key: ['service', 'timestamp', 'action', 'label', 'url'],
    columns: {
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        service: 'VARCHAR',
        action: 'VARCHAR',
        label: 'VARCHAR',
        secondary: 'VARCHAR',
        secondary_url: 'VARCHAR',
        target_id: 'VARCHAR',
        url: 'VARCHAR',
        domain: 'VARCHAR',
        origin: 'VARCHAR',
        place_lat: 'DOUBLE',
        place_lon: 'DOUBLE',
        lat: 'DOUBLE',
        lon: 'DOUBLE',
        loc_source: 'VARCHAR',
        is_ad: 'BOOLEAN',
    },
    derived: { act_id: 'INTEGER' },
    rowId: 'act_id',
});
