// @vitest-environment node
//
// Headless test of the replay's read against the real engine: each table is
// created from its own staging spec, and the fixtures are invented wall-clock
// strings, so nothing depends on the machine's timezone. `queryColumnar` is
// swapped for the Node connection, columns built from its rows.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import {
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { GOOGLE_ACTIVITY_TABLE, MESSAGES_TABLE, PLAYS_TABLE } from '../db';
import type { ModuleId } from '#lib/data/modules.ts';
import { REPLAY_KIND } from '#lib/calendar/replay.ts';
import { getReplayEvents } from './replayQueries';

const queryColumnar = vi.hoisted(() => vi.fn());
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    queryColumnar,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

const loaded = (...modules: ModuleId[]): Record<ModuleId, boolean> => ({
    listening: modules.includes('listening'),
    positions: modules.includes('positions'),
    messages: modules.includes('messages'),
    activity: modules.includes('activity'),
    steps: modules.includes('steps'),
    health: modules.includes('health'),
    photos: modules.includes('photos'),
});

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
    queryColumnar.mockClear();
    for (const spec of [PLAYS_TABLE, MESSAGES_TABLE, GOOGLE_ACTIVITY_TABLE]) {
        conn.query(`DROP TABLE IF EXISTS ${spec.table} CASCADE`);
        conn.query(`CREATE TABLE ${spec.table} (${spec.schema})`);
    }
    insert('messages', [
        { timestamp: '2025-03-10 08:30:00', date: '2025-03-10', direction: 'sent' },
        { timestamp: '2025-03-10 08:31:00', date: '2025-03-10', direction: 'received' },
        // Another year: the replay reads them all.
        { timestamp: '2023-07-14 22:00:00', date: '2023-07-14', direction: 'received' },
    ]);
    insert('plays', [
        { timestamp: '2025-03-10 08:00:00', date: '2025-03-10', ms_played: 180_000 },
        { timestamp: '2025-03-11 12:00:00', date: '2025-03-11', ms_played: null },
    ]);
    insert('google_activity', [
        { timestamp: '2025-03-10 09:00:00', date: '2025-03-10', service: 'image-search' },
        { timestamp: '2025-03-10 09:01:00', date: '2025-03-10', service: 'youtube' },
        { timestamp: '2025-03-10 09:02:00', date: '2025-03-10', service: 'maps' },
        // Panning the map: one look, logged three times within the second.
        { timestamp: '2025-03-10 09:02:00.250', date: '2025-03-10', service: 'maps' },
        { timestamp: '2025-03-10 09:02:00.700', date: '2025-03-10', service: 'maps' },
        { timestamp: '2025-03-10 09:03:00', date: '2025-03-10', service: 'google-translate' },
    ]);
});

describe('getReplayEvents', () => {
    it('reads every year of every loaded module, oldest first', async () => {
        const rows = await getReplayEvents(loaded('messages', 'listening', 'activity'));

        expect(Array.from(rows.ms, Number)).toEqual([
            ms('2023-07-14 22:00:00'),
            ms('2025-03-10 08:00:00'),
            ms('2025-03-10 08:30:00'),
            ms('2025-03-10 08:31:00'),
            ms('2025-03-10 09:00:00'),
            ms('2025-03-10 09:01:00'),
            ms('2025-03-10 09:02:00'),
            ms('2025-03-10 09:03:00'),
            ms('2025-03-11 12:00:00'),
        ]);
        expect(Array.from(rows.kind, Number)).toEqual([
            REPLAY_KIND.received,
            REPLAY_KIND.play,
            REPLAY_KIND.sent,
            REPLAY_KIND.received,
            // A Google activity by its service; any other service is a plain one.
            REPLAY_KIND.search,
            REPLAY_KIND.youtube,
            REPLAY_KIND.maps,
            REPLAY_KIND.activity,
            REPLAY_KIND.play,
        ]);
    });

    it('leaves the modules that are not loaded alone', async () => {
        const rows = await getReplayEvents(loaded('messages'));
        expect(Array.from(rows.kind, Number)).toEqual([
            REPLAY_KIND.received,
            REPLAY_KIND.sent,
            REPLAY_KIND.received,
        ]);

        queryColumnar.mockClear();
        expect((await getReplayEvents(loaded('positions'))).numRows).toBe(0);
        expect(queryColumnar).not.toHaveBeenCalled();
    });
});
