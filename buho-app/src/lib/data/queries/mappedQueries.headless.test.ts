// @vitest-environment node
//
// Headless test of Spotify Mapped's read against the real engine: the table is
// created from its own staging spec, and the fixtures are invented wall-clock
// strings, so nothing depends on the machine's timezone. `queryColumnar` is
// swapped for the Node connection, columns built from its rows.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import {
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { PLAYS_TABLE } from '../db';
import { getMappedPlays } from './mappedQueries';

const queryColumnar = vi.hoisted(() => vi.fn());
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    queryColumnar,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

const literal = (v: unknown) =>
    v === null ? 'NULL' : typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v);

function insert(table: string, rows: Record<string, unknown>[]): void {
    const columns = Object.keys(rows[0]);
    const values = rows
        .map((row) => `(${columns.map((column) => literal(row[column])).join(', ')})`)
        .join(',\n');
    conn.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values}`);
}

const ms = (wallClock: string) => Date.parse(`${wallClock.replace(' ', 'T')}Z`);

beforeAll(async () => {
    ({ db, conn } = await openHeadlessDuckDB());
    queryColumnar.mockImplementation(async (sql: string) => {
        const rows = conn
            .query(sql)
            .toArray()
            .map((row) => row.toJSON());
        const names = rows.length ? Object.keys(rows[0]) : [];
        return {
            numRows: rows.length,
            columns: Object.fromEntries(names.map((name) => [name, rows.map((r) => r[name])])),
        };
    });
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

beforeEach(() => {
    conn.query(`DROP TABLE IF EXISTS ${PLAYS_TABLE.table} CASCADE`);
    conn.query(`CREATE TABLE ${PLAYS_TABLE.table} (${PLAYS_TABLE.schema})`);
    insert('plays', [
        {
            timestamp: '2025-03-11 12:00:00',
            date: '2025-03-11',
            artist_name: 'Velvet Orchard',
            track_name: 'Low Tide',
            media_type: null,
        },
        {
            timestamp: '2025-03-10 08:00:00',
            date: '2025-03-10',
            artist_name: 'Amber Static',
            track_name: 'Paper Moon',
            media_type: 'track',
        },
        // A podcast's "artist" is its show.
        {
            timestamp: '2025-03-10 09:00:00',
            date: '2025-03-10',
            artist_name: 'Morning Talk',
            track_name: 'Episode 12',
            media_type: 'podcast',
        },
        {
            timestamp: '2025-03-10 10:00:00',
            date: '2025-03-10',
            artist_name: null,
            track_name: 'Untitled',
            media_type: 'track',
        },
    ]);
});

describe('getMappedPlays', () => {
    it('reads every music play with an artist, oldest first', async () => {
        const rows = await getMappedPlays();

        expect(rows.numRows).toBe(2);
        expect(Array.from(rows.ms, Number)).toEqual([
            ms('2025-03-10 08:00:00'),
            ms('2025-03-11 12:00:00'),
        ]);
        expect(Array.from(rows.artist)).toEqual(['Amber Static', 'Velvet Orchard']);
        expect(Array.from(rows.track)).toEqual(['Paper Moon', 'Low Tide']);
    });
});
