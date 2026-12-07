/**
 * SQLite database files, opened in the tab.
 *
 * Some exports are not exports at all but an app's own database — Apple
 * Photos keeps everything it knows about a library in one `Photos.sqlite`.
 * DuckDB has a `sqlite_scanner` extension, but its WebAssembly build opens
 * files through SQLite's own file layer, which has no access to the files
 * registered with DuckDB: every attach fails with "unable to open database
 * file". So these are read by SQLite itself, compiled to WebAssembly (sql.js),
 * from an in-memory copy of the file. Nothing is written back and nothing
 * outlives the read: the caller closes the database once its rows are out.
 */
import type { Database } from 'sql.js';
// Only a URL: the wasm is fetched from our own origin when `openSqlite` first
// runs, never on page load.
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';

/** The 16 bytes every SQLite 3 database file starts with. */
const MAGIC = 'SQLite format 3\0';

/** Whether these bytes are a SQLite 3 database file. */
export function isSqlite(bytes: Uint8Array): boolean {
    if (bytes.length < 100) return false;
    for (let i = 0; i < MAGIC.length; i++) {
        if (bytes[i] !== MAGIC.charCodeAt(i)) return false;
    }
    return true;
}

/** The page size a database file declares at offset 16; 1 stands for 65536. */
function pageSizeOf(image: Uint8Array): number {
    const raw = (image[16] << 8) | image[17];
    return raw === 1 ? 65_536 : raw;
}

const WAL_HEADER = 32;
const FRAME_HEADER = 24;

/**
 * SQLite's WAL checksum over `data[from, to)`, continuing from `[s0, s1]`.
 * Words are read big- or little-endian as the WAL's magic says.
 */
function walChecksum(
    view: DataView,
    from: number,
    to: number,
    bigEndian: boolean,
    seed: [number, number]
): [number, number] {
    let [s0, s1] = seed;
    for (let i = from; i < to; i += 8) {
        s0 = (s0 + view.getUint32(i, !bigEndian) + s1) >>> 0;
        s1 = (s1 + view.getUint32(i + 4, !bigEndian) + s0) >>> 0;
    }
    return [s0, s1];
}

/**
 * Fold a write-ahead log into its database file, as a checkpoint would.
 *
 * An app that keeps its database open — Photos' background daemon always does
 * — writes to `<name>-wal` first and only copies pages into the main file now
 * and then. Reading the main file alone would miss the most recent changes,
 * so the log's committed frames are replayed onto a copy of it here. Frames
 * are trusted only as far as SQLite itself would: the salts must match the
 * log's header, the running checksum must hold, and anything after the last
 * commit frame is a transaction that never finished, so it is left out.
 *
 * Returns the main file untouched when the log is empty, from another
 * database (page size mismatch), or unreadable.
 */
export function applyWal(main: Uint8Array, wal: Uint8Array): Uint8Array {
    if (wal.length < WAL_HEADER) return main;
    const view = new DataView(wal.buffer, wal.byteOffset, wal.byteLength);
    const magic = view.getUint32(0);
    if (magic !== 0x377f0682 && magic !== 0x377f0683) return main;
    const bigEndian = magic === 0x377f0683;
    const pageSize = view.getUint32(8);
    if (pageSize !== pageSizeOf(main)) return main;

    const salt1 = view.getUint32(16);
    const salt2 = view.getUint32(20);
    let sum = walChecksum(view, 0, 24, bigEndian, [0, 0]);
    if (sum[0] !== view.getUint32(24) || sum[1] !== view.getUint32(28)) return main;

    // Page number → offset of its latest committed copy in the log.
    const committed = new Map<number, number>();
    const pending = new Map<number, number>();
    let pages = 0;
    const frameSize = FRAME_HEADER + pageSize;

    for (let at = WAL_HEADER; at + frameSize <= wal.length; at += frameSize) {
        if (view.getUint32(at + 8) !== salt1 || view.getUint32(at + 12) !== salt2) break;
        sum = walChecksum(view, at, at + 8, bigEndian, sum);
        sum = walChecksum(view, at + FRAME_HEADER, at + frameSize, bigEndian, sum);
        if (sum[0] !== view.getUint32(at + 16) || sum[1] !== view.getUint32(at + 20)) break;

        pending.set(view.getUint32(at), at + FRAME_HEADER);
        const sizeAfterCommit = view.getUint32(at + 4);
        if (sizeAfterCommit > 0) {
            for (const [page, offset] of pending) committed.set(page, offset);
            pending.clear();
            pages = sizeAfterCommit;
        }
    }
    if (pages === 0) return main;

    const image = new Uint8Array(pages * pageSize);
    image.set(main.subarray(0, Math.min(main.length, image.length)));
    for (const [page, offset] of committed) {
        if (page > pages) continue;
        image.set(wal.subarray(offset, offset + pageSize), (page - 1) * pageSize);
    }
    return image;
}

/**
 * Mark an image as a rollback-journal database (header bytes 18–19 = 1).
 *
 * A file whose header says WAL makes SQLite look for the `-wal` and `-shm`
 * beside it, which an in-memory copy does not have. Once the log has been
 * folded in by {@link applyWal} there is nothing left for it to find, and the
 * flag only stands in the way. Patched on a copy, never on the caller's bytes
 * — unless `owned` says the image is already one of ours to change.
 */
export function asRollbackJournal(image: Uint8Array, owned = false): Uint8Array {
    if (image[18] === 1 && image[19] === 1) return image;
    const copy = owned ? image : image.slice();
    copy[18] = 1;
    copy[19] = 1;
    return copy;
}

/** One result set, as sql.js hands it over. */
export interface SqliteResult {
    columns: string[];
    values: unknown[][];
}

/** The part of a sql.js database the readers use, so tests can hand one in. */
export interface SqliteReader {
    exec(sql: string, params?: (string | number | null)[]): SqliteResult[];
}

/** Run a read and return its rows as objects keyed by column name. */
export function sqliteRows<T extends Record<string, unknown>>(
    db: SqliteReader,
    sql: string,
    params?: (string | number | null)[]
): T[] {
    const [result] = db.exec(sql, params);
    if (!result) return [];
    return result.values.map(
        (values) => Object.fromEntries(result.columns.map((column, i) => [column, values[i]])) as T
    );
}

let engine: Promise<Awaited<ReturnType<typeof import('sql.js').default>>> | null = null;

/** The SQLite engine, booted once and only when a database is dropped. */
function loadEngine() {
    engine ??= import('sql.js')
        .then(({ default: initSqlJs }) => initSqlJs({ locateFile: () => sqlWasmUrl }))
        .catch((error: unknown) => {
            engine = null;
            throw error;
        });
    return engine;
}

/**
 * Open a database file read from disk, with its write-ahead log if it had one.
 *
 * The bytes are copied into SQLite's memory, so the caller can let go of them.
 * Close the result when done: it holds the whole file.
 *
 * @throws {Error} If the bytes are not a SQLite database.
 */
export async function openSqlite(main: Uint8Array, wal?: Uint8Array): Promise<Database> {
    if (!isSqlite(main)) throw new Error('Not a SQLite database file');
    const SQL = await loadEngine();
    // A library's database runs to hundreds of megabytes: a log folded in is
    // already a fresh copy, so it is marked where it lies rather than copied
    // once more.
    const folded = wal ? applyWal(main, wal) : main;
    return new SQL.Database(asRollbackJournal(folded, folded !== main));
}
