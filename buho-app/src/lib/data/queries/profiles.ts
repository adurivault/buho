import { VIEWINGS_TABLE, query, refreshDerived, tableExists } from '#lib/data/db/index.ts';
import type { WatchingSource } from '#lib/types/watching.ts';

/**
 * The profiles of a streaming account, and which of them count.
 *
 * An account's export has everyone's viewings, and nothing that says whose
 * account it is. All of them count until the reader sets some aside.
 */
export interface ProfileCount {
    source: WatchingSource;
    name: string;
    minutes: number;
    counted: boolean;
}

const { table } = VIEWINGS_TABLE;

/** Every profile there is, the ones that watched the most first. */
export async function getProfiles(): Promise<ProfileCount[]> {
    if (!(await tableExists(table))) return [];
    return query<ProfileCount>(`
        SELECT
            source,
            profile AS name,
            CAST(SUM(seconds_watched) / 60 AS DOUBLE) AS minutes,
            BOOL_AND(mine IS DISTINCT FROM FALSE) AS counted
        FROM ${table}
        GROUP BY source, profile
        ORDER BY source, minutes DESC, name
    `);
}

/** Say which profiles of an account count; the others leave every view, and stay in the table. */
export async function setCountedProfiles(source: WatchingSource, names: string[]): Promise<void> {
    if (names.length === 0) throw new Error('At least one profile has to count');
    await query(
        `UPDATE ${table} SET mine = profile IN (${names.map(() => '?').join(', ')}) WHERE source = ?`,
        [...names, source]
    );
    await refreshDerived(VIEWINGS_TABLE);
}
