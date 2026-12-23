import type { Viewing } from '#lib/types/watching.ts';
import { defineTable } from './table';

/**
 * Films and episodes, a row per sitting.
 *
 * An account is often shared, and only its owner's to export: `mine` says which
 * profiles count, and is null, which counts too, until someone chooses (see
 * `setCountedProfiles`). Views read the `viewings` view, never this table: it
 * leaves out the profiles set aside.
 */
export const VIEWINGS_TABLE = defineTable<Viewing>()({
    table: 'viewing_records',
    key: ['source', 'timestamp', 'profile', 'title'],
    columns: {
        source: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        profile: 'VARCHAR',
        title: 'VARCHAR',
        // Not `show`, a word SQL keeps for itself.
        show_title: 'VARCHAR',
        kind: 'VARCHAR',
        season: 'VARCHAR',
        episode: 'VARCHAR',
        episode_number: 'INTEGER',
        seconds_watched: 'INTEGER',
        device: 'VARCHAR',
        device_family: 'VARCHAR',
        country: 'VARCHAR',
        autoplayed: 'BOOLEAN',
        mine: ['BOOLEAN', () => null],
    },
    derived: { viewing_id: 'INTEGER' },
    rowId: 'viewing_id',
    afterChange: (table) => [
        // A newer export of the same account brings its profiles again.
        `UPDATE ${table} SET mine = FALSE
         WHERE mine IS NULL
           AND (source, profile) IN (SELECT (source, profile) FROM ${table} WHERE mine = FALSE)`,
        `CREATE OR REPLACE VIEW viewings AS SELECT * FROM ${table} WHERE mine IS DISTINCT FROM FALSE`,
    ],
});
