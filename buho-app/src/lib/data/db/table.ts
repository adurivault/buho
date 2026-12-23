import { createTable, dropTable, query, tableExists, withJsonRows } from './client';

/**
 * A module's table, declared once: its columns, what identifies a row, and what
 * is worked out from the whole table after its rows change. Everything the
 * import needs — the schema, the staged JSON, the dedupe — follows from that.
 */

type SqlType =
    'VARCHAR' | 'VARCHAR[]' | 'TIMESTAMP' | 'DATE' | 'DOUBLE' | 'FLOAT[]' | 'INTEGER' | 'BOOLEAN';

type Camel<Name extends string> = Name extends `${infer Head}_${infer Tail}`
    ? `${Head}${Capitalize<Camel<Tail>>}`
    : Name;

/** A column and what it takes from a row, when that is not the field of the same name. */
type Read<Row> = readonly [type: SqlType, read: (row: Row) => unknown];

type Columns<Row, Name extends string> = {
    [N in Name]: Camel<N> extends keyof Row ? SqlType | Read<Row> : Read<Row>;
};

interface Declaration<Row, Name extends string> {
    table: string;
    /** Column name → its type, read off the row's field of that name in camelCase. */
    columns: Columns<Row, Name>;
    /**
     * The columns that identify a row, NULLs counting as equal: a row whose
     * twin is already stored is left out. Absent for a table rewritten whole.
     */
    key?: NoInfer<Name>[];
    /** Keep twins arriving in one drop, and only leave out those already stored. */
    keepTwins?: boolean;
    /** Columns no import provides, filled after the rows are in. */
    derived?: Record<string, SqlType>;
    /** The derived column holding a stable number per row. */
    rowId?: string;
    /** Statements to run whenever rows came or went: what they say is about the whole table. */
    afterChange?: (table: string) => string[];
}

export interface TableSpec<Row> {
    table: string;
    /** Column definitions, as for `CREATE TABLE`. */
    schema: string;
    /** The columns an import provides, comma-separated. */
    columns: string;
    /** The type of each of them, by name. */
    types: Record<string, SqlType>;
    /** Row → the JSON object DuckDB reads, keyed by column name. */
    toRecord: (row: Row) => Record<string, unknown>;
    /** Move the staged rows with no twin already stored into the table. */
    mergeSql: (target: string, staging: string) => string;
    rowId?: string;
    afterChange: (table: string) => string[];
}

const camel = (column: string) =>
    column.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());

/** `defineTable<Row>()({ … })`: the row type is given, the column names are read. */
export function defineTable<Row>() {
    return <Name extends string>(declaration: Declaration<Row, Name>): TableSpec<Row> => {
        const { table, key = [], keepTwins = false, derived = {}, rowId } = declaration;
        const fields = Object.entries<SqlType | Read<Row>>(declaration.columns).map(
            ([name, column]) => {
                const [type, read] =
                    typeof column === 'string'
                        ? [column, (row: Row) => row[camel(name) as keyof Row] as unknown]
                        : column;
                return { name, type, read };
            }
        );
        const columns = fields.map(({ name }) => name).join(', ');
        const definitions = [
            ...fields.map(({ name, type }) => [name, type]),
            ...Object.entries(derived),
        ];

        return {
            table,
            schema: definitions.map((definition) => definition.join(' ')).join(', '),
            columns,
            types: Object.fromEntries(fields.map(({ name, type }) => [name, type])),
            toRecord: (row) =>
                Object.fromEntries(fields.map(({ name, read }) => [name, read(row)])),
            mergeSql: (target, staging) => `
                INSERT INTO ${target} (${columns})
                SELECT ${columns} FROM ${staging} t
                WHERE NOT EXISTS (
                    SELECT 1 FROM ${target} stored
                    WHERE ${key.map((name) => `stored.${name} IS NOT DISTINCT FROM t.${name}`).join(' AND ')}
                )
                ${
                    // What is stored says nothing of twins arriving together.
                    keepTwins
                        ? ''
                        : `QUALIFY ROW_NUMBER() OVER (
                               PARTITION BY ${key.map((name) => `t.${name}`).join(', ')}
                           ) = 1`
                }
            `,
            rowId,
            afterChange: declaration.afterChange ?? (() => []),
        };
    };
}

/**
 * Rows per JSON batch. Serialising a whole import at once can exceed what a tab
 * can hold as one string — message text especially is heavy per row.
 */
const BATCH_SIZE = 50_000;

async function insertBatches<Row>(spec: TableSpec<Row>, into: string, rows: Row[]): Promise<void> {
    for (let offset = 0; offset < rows.length; offset += BATCH_SIZE) {
        await withJsonRows(
            rows.slice(offset, offset + BATCH_SIZE).map(spec.toRecord),
            (source) =>
                `INSERT INTO ${into} (${spec.columns}) SELECT ${spec.columns} FROM ${source}`
        );
    }
}

/**
 * Add rows to a module's table: the one way an import stores anything.
 *
 * Every import **appends**: Deezer must not erase Spotify, WhatsApp must not
 * erase Messenger, a Garmin export must not erase the Timeline already loaded.
 * Appending makes duplicates possible — re-dropping the same export — so rows
 * are staged first and only those with no twin stored are merged in.
 */
export async function insertRows<Row>(spec: TableSpec<Row>, rows: Row[]): Promise<void> {
    if (rows.length === 0) return;
    await mergeInto([spec], ([staging]) => insertBatches(spec, staging, rows));
}

/** What of a table it takes to add rows to it, whatever its rows are. */
type Mergeable = Pick<
    TableSpec<never>,
    'table' | 'schema' | 'mergeSql' | 'rowId' | 'afterChange' | 'types'
>;

/**
 * Add to several tables at once: `fill` is given a staging table for each, in
 * order, and nothing reaches the real ones unless it filled them all.
 */
export async function mergeInto(
    specs: Mergeable[],
    fill: (stagings: string[]) => Promise<void>
): Promise<void> {
    const stagings = specs.map(({ table }) => `${table}_incoming`);
    try {
        for (const [i, { schema }] of specs.entries()) {
            await query(`CREATE OR REPLACE TEMP TABLE ${stagings[i]} (${schema})`);
        }
        await fill(stagings);
        for (const [i, spec] of specs.entries()) {
            await createTable(spec.table, spec.schema);
            await query(spec.mergeSql(spec.table, stagings[i]));
            await query(`DROP TABLE ${stagings[i]}`);
        }
    } finally {
        for (const staging of stagings) await query(`DROP TABLE IF EXISTS ${staging}`);
    }
    for (const spec of specs) await refreshDerived(spec);
}

/** Write a table whole, in place of whatever it held. */
export async function replaceRows<Row>(spec: TableSpec<Row>, rows: Row[]): Promise<void> {
    await dropTable(spec.table);
    await createTable(spec.table, spec.schema);
    await insertBatches(spec, spec.table, rows);
}

/** Work out again what a table derives from all its rows, after some came or went. */
export async function refreshDerived(
    spec: Pick<TableSpec<never>, 'table' | 'rowId' | 'afterChange'>
): Promise<void> {
    if (!(await tableExists(spec.table))) return;
    // Copied, because `rowid` itself does not survive the table being rebuilt.
    if (spec.rowId) await query(`UPDATE ${spec.table} SET ${spec.rowId} = rowid`);
    for (const sql of spec.afterChange(spec.table)) await query(sql);
}
