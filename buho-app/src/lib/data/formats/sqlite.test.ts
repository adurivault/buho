// @vitest-environment node
//
// The write-ahead log is folded in by our own code, so it is checked against
// logs written by SQLite itself: Node's built-in `node:sqlite` writes a real
// database in WAL mode, with checkpoints turned off so every change stays in
// the log, and sql.js then reads what `applyWal` made of the pair.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import { applyWal, asRollbackJournal, isSqlite, sqliteRows } from './sqlite';

let dir: string | null = null;

afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
});

/**
 * A database in WAL mode after `transactions`, read off the disk while still
 * open — as a dropped library is, with Photos' daemon holding it.
 */
function walDatabase(transactions: string[]): { main: Uint8Array; wal: Uint8Array } {
    dir = mkdtempSync(path.join(tmpdir(), 'buho-wal-'));
    const file = path.join(dir, 'Library.sqlite');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA wal_autocheckpoint = 0');
    db.exec('CREATE TABLE before_log (n INTEGER)');
    db.exec('INSERT INTO before_log VALUES (1)');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    for (const sql of transactions) db.exec(sql);
    const main = new Uint8Array(readFileSync(file));
    const wal = new Uint8Array(readFileSync(`${file}-wal`));
    db.close();
    return { main, wal };
}

async function tablesIn(image: Uint8Array): Promise<string[]> {
    const SQL = await initSqlJs();
    const db = new SQL.Database(asRollbackJournal(image));
    try {
        return sqliteRows<{ name: string }>(
            db,
            `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`
        ).map((row) => row.name);
    } finally {
        db.close();
    }
}

describe('isSqlite', () => {
    it('knows a database file by its header', () => {
        const { main } = walDatabase([]);
        expect(isSqlite(main)).toBe(true);
        expect(isSqlite(new TextEncoder().encode('{"not": "a database"}'.padEnd(200)))).toBe(false);
    });
});

describe('applyWal', () => {
    it('brings in what only the log holds', async () => {
        const { main, wal } = walDatabase([
            'CREATE TABLE in_log (n INTEGER)',
            'INSERT INTO in_log VALUES (1), (2), (3)',
        ]);
        expect(await tablesIn(main)).toEqual(['before_log']);

        const image = applyWal(main, wal);
        expect(await tablesIn(image)).toEqual(['before_log', 'in_log']);

        const SQL = await initSqlJs();
        const db = new SQL.Database(asRollbackJournal(image));
        expect(sqliteRows(db, 'SELECT COUNT(*) AS n FROM in_log')).toEqual([{ n: 3 }]);
        db.close();
    });

    it('stops at a frame whose checksum fails, keeping the transactions before it', async () => {
        const { main, wal } = walDatabase([
            'CREATE TABLE first (n INTEGER)',
            'CREATE TABLE second (n INTEGER)',
        ]);
        const torn = wal.slice();
        // The last byte of the log belongs to the last frame's page.
        torn[torn.length - 1] ^= 0xff;
        expect(await tablesIn(applyWal(main, torn))).toEqual(['before_log', 'first']);
    });

    it('leaves the file alone with an empty or foreign log', async () => {
        const { main } = walDatabase([]);
        expect(applyWal(main, new Uint8Array())).toBe(main);
        expect(applyWal(main, new Uint8Array(64))).toBe(main);
    });
});

describe('asRollbackJournal', () => {
    it('clears the WAL flag on a copy', () => {
        const { main } = walDatabase([]);
        expect([main[18], main[19]]).toEqual([2, 2]);
        const patched = asRollbackJournal(main);
        expect([patched[18], patched[19]]).toEqual([1, 1]);
        expect([main[18], main[19]]).toEqual([2, 2]);
    });

    it('patches an image it owns where it lies, sparing a copy of a large file', () => {
        const { main, wal } = walDatabase(['CREATE TABLE in_log (n INTEGER)']);
        const folded = applyWal(main, wal);
        expect(folded).not.toBe(main);
        expect(asRollbackJournal(folded, true)).toBe(folded);
        expect([folded[18], folded[19]]).toEqual([1, 1]);
    });
});
