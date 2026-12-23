import {
    MODULE_TABLES,
    mergeInto,
    query,
    scopeOf,
    tableExists,
    withTextFile,
    type ModuleTable,
} from '#lib/data/db/index.ts';
import { forEachLine } from '#lib/data/formats/lines.ts';
import { gzipChunks, gunzipChunks } from '#lib/data/formats/inflate.ts';
import type { ModuleId } from '#lib/data/modules.ts';
import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';
import { chunksOf, type ImportEntry } from '#lib/data/sources/types.ts';
import { ImportError } from './errors';

/**
 * Everything loaded, in one file the reader keeps and drops back later.
 *
 * Buho stores nothing in the browser, so closing the tab loses hours of
 * gathering exports. This is the way out that keeps the promise: the file is
 * written on the reader's own disk, when they ask, and read like any export.
 *
 * It is gzipped JSON lines: a manifest, then for each table a line saying which
 * one and its rows, one a line. Only what the imports wrote is in it: what a
 * table derives is worked out again on the way in. Rows are never parsed here,
 * DuckDB writes them and DuckDB reads them back.
 */

/** Told apart by its extension: nothing else Buho reads has it. */
export const SESSION_FILE = /\.buho$/i;

/** Raised when a file written now could not be read by the code before. */
const VERSION = 1;

/** Rows per statement, either way: as many as fit in one string. */
const BATCH_ROWS = 20_000;

/** The first line of the file. */
interface Manifest {
    buho: number;
    tables: {
        table: string;
        module: ModuleId;
        rows: number;
        /** Rows by the export they came from, for the tables a module is counted in. */
        services?: Record<string, number>;
    }[];
}

/** The line announcing the rows of a table. */
interface TableHeader {
    table: string;
    rows: number;
}

/** The catalog ids of the exports a table can hold rows of. */
const servicesOf = ({ module, from }: ModuleTable): string[] =>
    'source' in from
        ? [from.source]
        : CATALOG_SOURCES.filter(({ fills }) => fills.includes(module)).map(({ id }) => id);

async function describe(table: ModuleTable): Promise<Manifest['tables'][number] | null> {
    const { spec, module, beside } = table;
    if (!(await tableExists(spec.table))) return null;
    const count = async (where = '', params: unknown[] = []) =>
        (await query<{ n: number }>(`SELECT count(*) AS n FROM ${spec.table} ${where}`, params))[0]
            .n;

    const rows = await count();
    if (rows === 0) return null;
    if (beside) return { table: spec.table, module, rows };

    const services: Record<string, number> = {};
    for (const service of servicesOf(table)) {
        const scope = scopeOf(table, service);
        const n = scope ? await count(`WHERE ${scope.column} = ?`, [scope.value]) : rows;
        if (n > 0) services[service] = n;
    }
    return { table: spec.table, module, rows, services };
}

/** The file, a piece of text at a time. */
async function* sessionText(
    modules: ModuleId[],
    onProgress: (share: number) => void
): AsyncGenerator<string> {
    const kept = MODULE_TABLES.filter(({ module }) => modules.includes(module));
    const manifest: Manifest = { buho: VERSION, tables: [] };
    for (const table of kept) {
        const found = await describe(table);
        if (found) manifest.tables.push(found);
    }
    yield `${JSON.stringify(manifest)}\n`;

    const total = manifest.tables.reduce((sum, { rows }) => sum + rows, 0);
    let written = 0;
    for (const { table, rows } of manifest.tables) {
        const { spec } = kept.find((candidate) => candidate.spec.table === table)!;
        yield `${JSON.stringify({ table, rows } satisfies TableHeader)}\n`;

        const [{ last }] = await query<{ last: number }>(`SELECT max(rowid) AS last FROM ${table}`);
        for (let from = 0; from <= last; from += BATCH_ROWS) {
            // In the order they came: a conversation's messages are numbered by it.
            const [{ lines, n }] = await query<{ lines: string | null; n: number }>(
                `SELECT string_agg(line, chr(10) ORDER BY id) AS lines, count(*) AS n
                 FROM (
                    SELECT rowid AS id, to_json({${spec.columns
                        .split(', ')
                        .map((column) => `'${column}': ${column}`)
                        .join(', ')}})::VARCHAR AS line
                    FROM ${table}
                    WHERE rowid >= ${from} AND rowid < ${from + BATCH_ROWS}
                 )`
            );
            if (lines) yield `${lines}\n`;
            written += n;
            onProgress(written / total);
        }
    }
}

/** Write what these modules hold into one file. */
export async function writeSession(
    modules: ModuleId[],
    onProgress: (share: number) => void = () => {}
): Promise<Blob> {
    const encoder = new TextEncoder();
    async function* bytes() {
        for await (const text of sessionText(modules, onProgress)) yield encoder.encode(text);
    }
    const parts: BlobPart[] = [];
    for await (const chunk of gzipChunks(bytes())) parts.push(chunk as unknown as BlobPart);
    return new Blob(parts, { type: 'application/gzip' });
}

const damaged = (name: string) =>
    new ImportError(
        'session-damaged',
        `"${name}" can't be read as a Buho session. The file may be damaged or cut short: nothing was loaded from it.`
    );

/** What a session file holds, by module, as the import report counts it. */
export type SessionContents = {
    module: ModuleId;
    rows: number;
    services: Record<string, number>;
}[];

/** The first line of the file, read alone. */
export async function readManifest(entry: ImportEntry): Promise<Manifest> {
    let text = '';
    const decoder = new TextDecoder();
    let manifest: Partial<Manifest>;
    try {
        for await (const chunk of gunzipChunks(chunksOf(entry))) {
            text += decoder.decode(chunk, { stream: true });
            if (text.includes('\n')) break;
        }
        manifest = JSON.parse(text.slice(0, text.indexOf('\n')));
    } catch {
        throw damaged(entry.name);
    }
    if (typeof manifest.buho !== 'number' || !Array.isArray(manifest.tables)) {
        throw damaged(entry.name);
    }
    if (manifest.buho > VERSION) {
        throw new ImportError(
            'session-damaged',
            `"${entry.name}" was saved by a newer version of Buho. Reload the page to get it, then drop the file again.`
        );
    }
    return manifest as Manifest;
}

/** What a manifest promises, table by table, reduced to the modules it fills. */
export const contentsOf = ({ tables }: Manifest): SessionContents =>
    tables.flatMap(({ module, rows, services }) => (services ? [{ module, rows, services }] : []));

/**
 * Put a session's rows back, next to what is already loaded.
 *
 * They go through the same dedupe as any import, so dropping a session over the
 * exports it was made of changes nothing. All of it is read before any of it is
 * stored: a file cut short by a full disk says so rather than losing a year.
 */
export async function restoreSession(
    entry: ImportEntry,
    { tables }: Manifest,
    onProgress: (share: number) => void = () => {}
): Promise<void> {
    // A table this version no longer has is left out rather than failing the rest.
    const specs = tables.flatMap(({ table }) => {
        const known = MODULE_TABLES.find(({ spec }) => spec.table === table);
        return known ? [known.spec] : [];
    });
    const total = tables.reduce((sum, { rows }) => sum + rows, 0);

    await mergeInto(specs, async (stagings) => {
        let read = 0;
        let inManifest = true;
        /** The table whose rows are coming, and how many of them are left. */
        let current: { index: number; left: number } = { index: -1, left: 0 };
        let batch: string[] = [];

        const flush = async () => {
            if (batch.length === 0) return;
            const lines = batch;
            batch = [];
            read += lines.length;
            onProgress(read / total);
            const spec = specs[current.index];
            if (!spec) return;
            const columns = Object.entries(spec.types)
                .map(([name, type]) => `${name}: '${type}'`)
                .join(', ');
            await withTextFile(
                lines.join('\n'),
                (file) => `
                    INSERT INTO ${stagings[current.index]} (${spec.columns})
                    SELECT ${spec.columns}
                    FROM read_json(${file}, format = 'newline_delimited', columns = {${columns}})`
            );
        };

        try {
            await forEachLine(gunzipChunks(chunksOf(entry)), (line) => {
                if (inManifest) {
                    inManifest = false;
                    return;
                }
                if (current.left === 0) {
                    const header = JSON.parse(line) as TableHeader;
                    current = {
                        index: specs.findIndex(({ table }) => table === header.table),
                        left: header.rows,
                    };
                    return;
                }
                batch.push(line);
                current.left -= 1;
                if (batch.length === BATCH_ROWS || current.left === 0) return flush();
            });
        } catch (error) {
            console.error(`Could not read "${entry.name}":`, error);
            throw damaged(entry.name);
        }
        if (read !== total) throw damaged(entry.name);
    });
}
