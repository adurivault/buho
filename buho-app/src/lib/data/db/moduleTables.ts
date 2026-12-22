import type { ModuleId } from '../modules';
import { GOOGLE_ACTIVITY_TABLE } from './activity';
import { deleteBy, dropTable } from './client';
import { HEALTH_READINGS_TABLE } from './health';
import { MESSAGES_TABLE } from './messages';
import { PHOTOS_TABLE, PHOTO_FACES_TABLE } from './photos';
import { PLAYS_TABLE } from './plays';
import { LOCATION_SEGMENTS_TABLE } from './positions';
import { GAIT_READINGS_TABLE, STEP_PACKETS_TABLE } from './steps';
import { refreshDerived, type TableSpec } from './table';

/**
 * The tables an import fills, and how to tell which export a row came from.
 *
 * Most are shared — three music services write to `plays`, a phone and a watch
 * to `location_segments` — so counting or removing an export has to pick its own
 * rows out. A table nothing shares names its one export instead.
 */
export interface ModuleTable {
    module: ModuleId;
    spec: TableSpec<never>;
    /** The column holding the export's catalog id, or the only export that writes here. */
    from: { column: 'source' | 'network' } | { source: string };
    /**
     * Rows a module carries beside what it counts — how the steps were walked,
     * next to the steps. Left out of the tallies, which count a module in one unit.
     */
    beside?: true;
}

export const MODULE_TABLES: ModuleTable[] = [
    { module: 'listening', spec: PLAYS_TABLE, from: { column: 'source' } },
    { module: 'positions', spec: LOCATION_SEGMENTS_TABLE, from: { column: 'source' } },
    { module: 'messages', spec: MESSAGES_TABLE, from: { column: 'network' } },
    { module: 'activity', spec: GOOGLE_ACTIVITY_TABLE, from: { source: 'google-activity' } },
    { module: 'steps', spec: STEP_PACKETS_TABLE, from: { column: 'source' } },
    { module: 'steps', spec: GAIT_READINGS_TABLE, from: { source: 'apple-health' }, beside: true },
    { module: 'health', spec: HEALTH_READINGS_TABLE, from: { source: 'garmin' } },
    { module: 'photos', spec: PHOTOS_TABLE, from: { column: 'source' } },
    { module: 'photos', spec: PHOTO_FACES_TABLE, from: { column: 'source' }, beside: true },
];

/** The name of the table a module counts its rows in. */
export const tableOf = (module: ModuleId): string =>
    MODULE_TABLES.find((table) => table.module === module && !table.beside)!.spec.table;

/** Which export each row of a table came from, by catalog id. */
export function exportOf<Row>(spec: TableSpec<Row>): (row: Row) => string {
    const { from } = MODULE_TABLES.find((table) => table.spec === spec)!;
    return 'source' in from
        ? () => from.source
        : (row) => (row as Record<string, string>)[from.column];
}

/** The rows of one export in a table, as `countRows` takes them; all of them when it shares it with none. */
export const scopeOf = ({ from }: ModuleTable, source: string) =>
    'column' in from ? { column: from.column, value: source } : undefined;

/** Take one export's rows out of a table, and work out again what the rest derive. */
export async function removeRows(table: ModuleTable, source: string): Promise<void> {
    const scope = scopeOf(table, source);
    if (!scope) return dropTable(table.spec.table);
    await deleteBy(table.spec.table, scope.column, scope.value);
    await refreshDerived(table.spec);
}
