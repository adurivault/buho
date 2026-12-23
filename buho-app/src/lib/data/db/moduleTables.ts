import type { ModuleId } from '../modules';
import { GOOGLE_ACTIVITY_TABLE } from './activity';
import { createTable, deleteBy, dropTable, tableExists } from './client';
import { HEALTH_READINGS_TABLE } from './health';
import { MESSAGES_TABLE } from './messages';
import { PHOTOS_TABLE, PHOTO_FACES_TABLE } from './photos';
import { PLAYS_TABLE } from './plays';
import { LOCATION_SEGMENTS_TABLE } from './positions';
import { SLEEP_STRETCHES_TABLE } from './sleep';
import { GAIT_READINGS_TABLE, STEP_PACKETS_TABLE } from './steps';
import { refreshDerived, type TableSpec } from './table';
import { VIEWINGS_TABLE } from './viewings';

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
    { module: 'watching', spec: VIEWINGS_TABLE, from: { column: 'source' } },
    { module: 'positions', spec: LOCATION_SEGMENTS_TABLE, from: { column: 'source' } },
    { module: 'messages', spec: MESSAGES_TABLE, from: { column: 'network' } },
    { module: 'activity', spec: GOOGLE_ACTIVITY_TABLE, from: { source: 'google-activity' } },
    { module: 'steps', spec: STEP_PACKETS_TABLE, from: { column: 'source' } },
    { module: 'steps', spec: GAIT_READINGS_TABLE, from: { source: 'apple-health' }, beside: true },
    { module: 'health', spec: HEALTH_READINGS_TABLE, from: { column: 'source' } },
    // Counted like the readings: a phone with no watch fills nothing else here.
    { module: 'health', spec: SLEEP_STRETCHES_TABLE, from: { column: 'source' } },
    { module: 'photos', spec: PHOTOS_TABLE, from: { column: 'source' } },
    { module: 'photos', spec: PHOTO_FACES_TABLE, from: { column: 'source' }, beside: true },
];

/** The tables of a module, those beside it included. */
export const tablesOf = (module: ModuleId): ModuleTable[] =>
    MODULE_TABLES.filter((table) => table.module === module);

/** The names of the tables a module counts its rows in. */
export const countedTables = (module: ModuleId): string[] =>
    tablesOf(module).flatMap(({ spec, beside }) => (beside ? [] : [spec.table]));

/**
 * Create the tables a module counts that nothing filled. A module can be loaded
 * with one of them only — nights and not a single heartbeat — and whatever reads
 * the other should find it empty, not missing.
 */
export async function completeTables(module: ModuleId): Promise<void> {
    for (const { spec, beside } of tablesOf(module)) {
        if (beside || (await tableExists(spec.table))) continue;
        await createTable(spec.table, spec.schema);
        await refreshDerived(spec);
    }
}

export const isBeside = (spec: Pick<TableSpec<never>, 'table'>): boolean =>
    MODULE_TABLES.some((table) => table.spec.table === spec.table && table.beside === true);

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
