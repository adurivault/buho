import { resolve } from '$app/paths';
// Type-only: the package's Node entry point reads `workerData` as it loads and
// throws outside a worker, so importing it for real breaks any server render of
// a page that merely links to a dataset. The module is pulled in at
// `initDuckDB`, which is browser-only by nature.
import type * as duckdb from '@duckdb/duckdb-wasm';
import duckdb_wasm from '@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url';
import mvp_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url';
import duckdb_wasm_eh from '@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url';
import eh_worker from '@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url';

const MANUAL_BUNDLES: duckdb.DuckDBBundles = {
    mvp: { mainModule: duckdb_wasm, mainWorker: mvp_worker },
    eh: { mainModule: duckdb_wasm_eh, mainWorker: eh_worker },
};

/** An Arrow table, as much of it as the app reads. */
interface EngineResult {
    numRows: number;
    schema: { fields: { name: string }[] };
    toArray(): { toJSON(): Record<string, unknown> }[];
    getChild(name: string): { toArray(): ArrayLike<unknown> } | null;
}

/**
 * What the app asks of DuckDB. In the browser that is the worker; in the
 * `*.headless.test.ts` suites it is the synchronous Node build of the same
 * engine, so everything above this line runs there unchanged.
 */
export interface Engine {
    query(sql: string): EngineResult | Promise<EngineResult>;
    prepare(sql: string): PreparedQuery | Promise<PreparedQuery>;
    registerFileText(name: string, text: string): unknown;
}

interface PreparedQuery {
    query(...params: unknown[]): EngineResult | Promise<EngineResult>;
    close(): unknown;
}

/** SUM and decimal literals arrive as decimals Arrow has no JavaScript number for: read as doubles. */
export const ENGINE_CONFIG = { query: { castDecimalToDouble: true } } as const;

let engine: Engine | null = null;

/** Answer every query from here on with `next`. */
export function useEngine(next: Engine | null): void {
    engine = next;
}

function currentEngine(): Engine {
    if (!engine) throw new Error('Database not initialized. Call initDuckDB() first.');
    return engine;
}

// Validation: SQL identifier (table/column names) to prevent SQL injection
const VALID_IDENTIFIER = /^[a-z_][a-z0-9_]*$/i;
export function validateIdentifier(name: string, context: string): void {
    if (!VALID_IDENTIFIER.test(name)) {
        throw new Error(
            `Invalid ${context} name: "${name}". Only alphanumeric characters and underscores allowed.`
        );
    }
}

const toCamelCase = (column: string) =>
    column.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());

/** An Arrow list, which only gives its items one by one. */
interface ArrowList {
    length: number;
    get(index: number): unknown;
}

const isArrowList = (value: object): value is ArrowList =>
    'get' in value && typeof value.get === 'function' && 'length' in value;

/** A cell as the app reads it: a BIGINT as a number, a list as an array. */
function toPlain(value: unknown): unknown {
    if (typeof value === 'bigint') return Number(value);
    if (value === null || typeof value !== 'object' || !isArrowList(value)) return value;
    return Array.from({ length: value.length }, (_, i) => toPlain(value.get(i)));
}

/**
 * The one boot every caller shares, from the first request onwards.
 *
 * The engine is ~33 MB of WebAssembly, so it starts when something is about to
 * need it — an import, the sample, a file dragged over the page — rather than
 * with the page: a visitor reading a how-to, or on a phone, never pays for it.
 * Callers that need it await this; callers that only expect it soon use
 * {@link warmUpDuckDB}. Both land on the same promise, so however many ask, and
 * whenever, the engine boots once and nobody proceeds before it is ready.
 */
let boot: Promise<void> | null = null;

export function initDuckDB(): Promise<void> {
    boot ??= startDuckDB().catch((error: unknown) => {
        // Forgotten, so the next caller tries again rather than inheriting it.
        boot = null;
        throw error;
    });
    return boot;
}

/**
 * Start the engine without waiting for it, on a sign that it will be needed.
 *
 * A failure here is left for later: whoever awaits {@link initDuckDB} next
 * retries, and reports the error where the visitor is looking.
 */
export function warmUpDuckDB(): void {
    initDuckDB().catch(() => {});
}

async function startDuckDB(): Promise<void> {
    const { selectBundle, ConsoleLogger, AsyncDuckDB } = await import('@duckdb/duckdb-wasm');
    const bundle = await selectBundle(MANUAL_BUNDLES);
    const instance = new AsyncDuckDB(new ConsoleLogger(), new Worker(bundle.mainWorker!));
    await instance.instantiate(bundle.mainModule, bundle.pthreadWorker);
    await instance.open(ENGINE_CONFIG);
    const connection = await instance.connect();
    await connection.query(`SET custom_extension_repository='${extensionRepository()}'`);

    // Published only once usable: `isReady()` and every query read it.
    useEngine({
        query: (sql) => connection.query(sql),
        prepare: (sql) => connection.prepare(sql),
        registerFileText: (name, text) => instance.registerFileText(name, text),
    });
}

/**
 * Where DuckDB may fetch the extensions it autoloads.
 *
 * Left alone it goes to extensions.duckdb.org, and since every ingestion path
 * below reads through `read_json_auto`, that means a third party receives a
 * request — and the user's IP — on every single import, and hands back
 * executable code. It is also why an import cannot work offline.
 *
 * `scripts/fetch-duckdb-extensions.mjs` mirrors the same signed binaries into
 * static/duckdb-extensions/ at build time; DuckDB appends
 * `/v<version>/<platform>/<name>.duckdb_extension.wasm` to what is set here.
 * Note this is the *worker's* request, which the app's content-security policy
 * does not reach (see vite.config.ts) — keeping the fetch same-origin is what
 * closes it, not the policy.
 */
function extensionRepository(): string {
    return `${location.origin}${resolve('')}duckdb-extensions`;
}

export function isReady(): boolean {
    return engine !== null;
}

async function run(sql: string, params: unknown[]): Promise<EngineResult> {
    if (params.length === 0) return currentEngine().query(sql);
    // Prepared statement: values are bound, never interpolated into the SQL.
    const statement = await currentEngine().prepare(sql);
    try {
        return await statement.query(...params);
    } finally {
        await statement.close();
    }
}

/**
 * The rows of a query, their snake_case columns renamed to camelCase. Every
 * number is a plain JavaScript number, whatever DuckDB counted it in; a cell
 * can still be NULL.
 */
export async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const result = await run(sql, params);
    const names = result.schema.fields.map(({ name }) => [name, toCamelCase(name)] as const);
    return result.toArray().map((row) => {
        const cells = row.toJSON();
        const out: Record<string, unknown> = {};
        for (const [name, key] of names) out[key] = toPlain(cells[name]);
        return out as T;
    });
}

/**
 * Columnar variant of `query`: each result column as one array, instead of one
 * JS object per row. For the large results (all location segments) this skips
 * the per-row object churn. Column names are the SQL output names verbatim, so
 * alias them as you want them.
 */
export async function queryColumnar(
    sql: string
): Promise<{ numRows: number; columns: Record<string, ArrayLike<unknown>> }> {
    const result = await run(sql, []);
    const columns: Record<string, ArrayLike<unknown>> = {};
    for (const { name } of result.schema.fields) {
        const values = result.getChild(name)?.toArray() ?? [];
        columns[name] =
            values instanceof BigInt64Array || values instanceof BigUint64Array
                ? Float64Array.from(values, Number)
                : values;
    }
    return { numRows: result.numRows, columns };
}

export async function createTable(name: string, schema: string): Promise<void> {
    validateIdentifier(name, 'table');
    await query(`CREATE TABLE IF NOT EXISTS ${name} (${schema})`);
}

// Load the `spatial` extension (ST_Contains, ST_Point, …). Lazy and idempotent:
// only the location views need GIS, so nobody else pays for its
// 23 MB. Fetched from our own origin like `json` (see `extensionRepository`).
let spatialLoaded = false;
export async function loadSpatial(): Promise<void> {
    if (spatialLoaded) return;
    await query('INSTALL spatial');
    await query('LOAD spatial');
    spatialLoaded = true;
}

let fileCounter = 0;

/** Run one statement over a text handed to DuckDB as a file, named in `buildSql`. */
export async function withTextFile(
    text: string,
    buildSql: (file: string) => string
): Promise<void> {
    const { registerFileText } = currentEngine();
    const file = `rows_${fileCounter++}.json`;
    await registerFileText(file, text);
    try {
        await query(buildSql(`'${file}'`));
    } finally {
        // Emptied rather than dropped: dropFile is not available in every build.
        await registerFileText(file, '');
    }
}

/**
 * Hand `rows` to DuckDB as a temporary JSON file and run one statement that
 * reads from it: `buildSql` receives the `read_json_auto('…')` expression.
 */
export async function withJsonRows(
    rows: unknown[],
    buildSql: (source: string) => string
): Promise<void> {
    if (rows.length === 0) return;
    await withTextFile(JSON.stringify(rows), (file) => buildSql(`read_json_auto(${file})`));
}

export async function dropTable(name: string): Promise<void> {
    validateIdentifier(name, 'table');
    await query(`DROP TABLE IF EXISTS ${name}`);
}

/**
 * Whether a table has been created yet.
 *
 * A table only comes into existence with the first import that fills it, so
 * every read that isn't gated on a successful import has to ask first —
 * `SELECT` against a missing table throws rather than returning nothing.
 */
export async function tableExists(name: string): Promise<boolean> {
    validateIdentifier(name, 'table');
    const rows = await query<{ n: number }>(
        `SELECT count(*) AS n FROM duckdb_tables() WHERE table_name = ?`,
        [name]
    );
    return rows[0].n > 0;
}

/** How many rows a table holds, or one provider's in it; 0 if it was never created. */
export async function countRows(
    name: string,
    where?: { column: string; value: string }
): Promise<number> {
    if (!(await tableExists(name))) return 0;
    if (where) validateIdentifier(where.column, 'column');
    const rows = await query<{ n: number }>(
        `SELECT count(*) AS n FROM ${name} ${where ? `WHERE ${where.column} = ?` : ''}`,
        where ? [where.value] : []
    );
    return rows[0].n;
}

/**
 * Delete the rows one provider contributed, leaving the others in place.
 *
 * The tables are shared — Spotify and Deezer both live in `plays`, a watch and a
 * phone both in `location_segments` — so removing a source is a scoped DELETE,
 * never a DROP. Missing table is a no-op: there is nothing of that source to
 * remove.
 */
export async function deleteBy(table: string, column: string, value: string): Promise<void> {
    validateIdentifier(table, 'table');
    validateIdentifier(column, 'column');
    if (!(await tableExists(table))) return;
    await query(`DELETE FROM ${table} WHERE ${column} = ?`, [value]);
}
