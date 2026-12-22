/**
 * The real DuckDB engine, for `*.headless.test.ts` suites.
 *
 * DuckDB-WASM's worker bundle can't run in JSDOM, but `duckdb-node-blocking`
 * runs the same wasm core synchronously in Node. Plugged in as the app's engine
 * (see `useEngine`), it answers the real `query`, `insertRows` and the rest, so
 * a suite calls the app's own functions and mocks nothing. Test-only: nothing in
 * the app imports this.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import { ENGINE_CONFIG, createTable, query, useEngine, withJsonRows, type Engine } from './client';
import { refreshDerived, type TableSpec } from './table';

const DIST = path.resolve(process.cwd(), 'node_modules/@duckdb/duckdb-wasm/dist');

/**
 * Answer the app's queries with an engine of its own, for the length of a suite.
 * `sent` lists the statements it received: empty it before counting them.
 */
export function useHeadlessEngine(): { sent: string[] } {
    const sent: string[] = [];
    let close = () => {};
    beforeAll(async () => {
        const require = createRequire(import.meta.url);
        const duckdb = require(path.join(DIST, 'duckdb-node-blocking.cjs'));
        const bundles = {
            mvp: { mainModule: path.join(DIST, 'duckdb-mvp.wasm'), mainWorker: null },
            eh: { mainModule: path.join(DIST, 'duckdb-eh.wasm'), mainWorker: null },
        };
        const db = await duckdb.createDuckDB(bundles, new duckdb.VoidLogger(), duckdb.NODE_RUNTIME);
        await db.instantiate(() => {});
        db.open(ENGINE_CONFIG);
        const connection: Pick<Engine, 'query' | 'prepare'> & { close(): void } = db.connect();
        useEngine({
            query: (sql) => {
                sent.push(sql);
                return connection.query(sql);
            },
            prepare: (sql) => {
                sent.push(sql);
                return connection.prepare(sql);
            },
            registerFileText: (name, text) => db.registerFileText(name, text),
        });
        close = () => connection.close();
    });
    afterAll(() => {
        useEngine(null);
        close();
    });
    return { sent };
}

/** The first cell of a one-row result, as a number. */
export async function scalar(sql: string): Promise<number> {
    const [row] = await query<Record<string, unknown>>(sql);
    return Number(Object.values(row)[0]);
}

/**
 * Fill a table with rows given column by column, in place of what it held: for a
 * test that only cares about a few of them, or about one no import provides.
 */
export async function storeColumns(
    spec: Pick<TableSpec<never>, 'table' | 'schema' | 'rowId' | 'afterChange'>,
    rows: Record<string, unknown>[]
): Promise<void> {
    await query(`DROP TABLE IF EXISTS ${spec.table} CASCADE`);
    await createTable(spec.table, spec.schema);
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))].join(', ');
    await withJsonRows(
        rows,
        (source) => `INSERT INTO ${spec.table} (${columns}) SELECT ${columns} FROM ${source}`
    );
    await refreshDerived(spec);
}
