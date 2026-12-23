// A session saved and dropped back, on the real engine: every table's rows come
// back as they were, a second drop changes nothing, and a file cut short stores
// nothing at all.
import { beforeEach, describe, expect, it } from 'vitest';
import {
    HEALTH_READINGS_TABLE,
    MESSAGES_TABLE,
    MODULE_TABLES,
    PHOTOS_TABLE,
    PLAYS_TABLE,
    VIEWINGS_TABLE,
    query,
} from '#lib/data/db/index.ts';
import { scalar, storeColumns, useHeadlessEngine } from '#lib/data/db/headless.testutil.ts';
import { setCountedProfiles } from '#lib/data/queries/profiles.ts';
import type { ImportEntry } from '#lib/data/sources/types.ts';
import { contentsOf, readManifest, restoreSession, writeSession } from './session';

useHeadlessEngine();

const PLAY = { source: 'spotify', track_name: 'Song', artist_name: 'Artist', ms_played: 1000 };
const MESSAGE = { network: 'whatsapp', thread: 'Alice', sender: 'Alice', direction: 'received' };

beforeEach(async () => {
    for (const { spec } of MODULE_TABLES) {
        await query(`DROP TABLE IF EXISTS ${spec.table} CASCADE`);
    }
    await storeColumns(PLAYS_TABLE, [
        { ...PLAY, timestamp: '2024-05-01 10:00:00', date: '2024-05-01', skipped: false },
        { ...PLAY, timestamp: '2024-05-02 10:00:00', date: '2024-05-02', source: 'deezer' },
    ]);
    await storeColumns(MESSAGES_TABLE, [
        { ...MESSAGE, timestamp: '2024-05-01 10:00:00', text: 'a "quoted"\nline — é 🎉' },
        // Twice in the same second: two messages, not one.
        { ...MESSAGE, timestamp: '2024-05-01 10:00:01', text: 'ok' },
        { ...MESSAGE, timestamp: '2024-05-01 10:00:01', text: 'ok' },
    ]);
    await storeColumns(PHOTOS_TABLE, [
        { source: 'apple-photos', uuid: 'A', people: ['Sam', 'Alex'], lat: 1.23456789012345 },
        { source: 'apple-photos', uuid: 'B', people: [], lat: null },
    ]);
});

const asEntry = async (file: Blob, name = 'mine.buho'): Promise<ImportEntry> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return {
        path: name,
        name,
        peek: async () => '',
        text: async () => '',
        bytes: async () => bytes,
    };
};

const gzip = async (text: string) => {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    return asEntry(await new Response(stream).blob());
};

const snapshot = async (table: string) => query(`SELECT * FROM ${table} ORDER BY ALL`);
const MODULES = ['listening', 'messages', 'photos'] as const;

describe('a saved session', () => {
    it('comes back as it was, derived columns included', async () => {
        const tables = ['play_records', 'messages', 'photos'];
        const before = await Promise.all(tables.map(snapshot));
        const entry = await asEntry(await writeSession([...MODULES]));
        for (const table of tables) await query(`DROP TABLE ${table} CASCADE`);

        await restoreSession(entry, await readManifest(entry));

        expect(await Promise.all(tables.map(snapshot))).toEqual(before);
    });

    it('changes nothing over what it was made of', async () => {
        const entry = await asEntry(await writeSession([...MODULES]));
        await restoreSession(entry, await readManifest(entry));
        expect(await scalar('SELECT count(*) FROM plays')).toBe(2);
        expect(await scalar('SELECT count(*) FROM messages')).toBe(3);
    });

    it('keeps the profiles set aside, set aside', async () => {
        const viewing = { source: 'netflix', date: '2024-05-01', seconds_watched: 60 };
        await storeColumns(VIEWINGS_TABLE, [
            { ...viewing, timestamp: '2024-05-01 20:00:00', profile: 'Robin', title: 'A' },
            { ...viewing, timestamp: '2024-05-01 20:00:00', profile: 'Sacha', title: 'B' },
        ]);
        await setCountedProfiles('netflix', ['Robin']);
        const entry = await asEntry(await writeSession(['watching']));
        await query('DROP TABLE viewing_records CASCADE');
        await query('DROP VIEW IF EXISTS viewings');

        await restoreSession(entry, await readManifest(entry));

        expect(await scalar('SELECT count(*) FROM viewing_records')).toBe(2);
        expect(await query('SELECT profile FROM viewings')).toEqual([{ profile: 'Robin' }]);
    });

    it('says what it holds, export by export', async () => {
        const entry = await asEntry(await writeSession([...MODULES]));
        expect(contentsOf(await readManifest(entry))).toEqual([
            { module: 'listening', rows: 2, services: { spotify: 1, deezer: 1 } },
            { module: 'messages', rows: 3, services: { whatsapp: 3 } },
            { module: 'photos', rows: 2, services: { 'apple-photos': 2 } },
        ]);
    });

    it('leaves out the modules it is not asked for', async () => {
        const entry = await asEntry(await writeSession(['messages']));
        expect((await readManifest(entry)).tables.map(({ table }) => table)).toEqual(['messages']);
    });

    it('goes through more rows than fit in one batch', async () => {
        await query('DROP TABLE IF EXISTS health_readings');
        await query(`CREATE TABLE health_readings (${HEALTH_READINGS_TABLE.schema})`);
        await query(
            `INSERT INTO health_readings (timestamp, date, metric, value)
             SELECT TIMESTAMP '2024-01-01' + INTERVAL (i) MINUTE, DATE '2024-01-01', 'stress', i
             FROM range(45001) t(i)`
        );
        const shares: number[] = [];
        const entry = await asEntry(await writeSession(['health'], (share) => shares.push(share)));
        await query('DROP TABLE health_readings');

        await restoreSession(entry, await readManifest(entry));

        expect(shares.at(-1)).toBe(1);
        expect(await scalar('SELECT sum(value) FROM health_readings')).toBe((45000 * 45001) / 2);
    });

    it('stores nothing from a file cut short', async () => {
        const file = await writeSession([...MODULES]);
        const entry = await asEntry(file.slice(0, file.size - 60));
        await query('DROP TABLE play_records CASCADE');

        const manifest = await readManifest(entry).catch(() => null);
        // Cut so early that even its first line is gone, or cut in its rows.
        if (manifest) {
            await expect(restoreSession(entry, manifest)).rejects.toMatchObject({
                code: 'session-damaged',
            });
        }
        expect(
            await scalar("SELECT count(*) FROM duckdb_tables() WHERE table_name = 'play_records'")
        ).toBe(0);
    });

    it('refuses what is no session, and what a newer version wrote', async () => {
        await expect(readManifest(await asEntry(new Blob(['hello'])))).rejects.toMatchObject({
            code: 'session-damaged',
        });
        await expect(readManifest(await gzip('{"a":1}\n'))).rejects.toThrow(/mine\.buho/);
        await expect(readManifest(await gzip('{"buho":99,"tables":[]}\n'))).rejects.toThrow(
            /newer version/
        );
    });

    it('reads a table that has gained a column since, and lost one', async () => {
        const entry = await gzip(
            [
                '{"buho":1,"tables":[{"table":"play_records","module":"listening","rows":1,"services":{"spotify":1}},{"table":"gone","module":"listening","rows":1}]}',
                '{"table":"gone","rows":1}',
                '{"anything":1}',
                '{"table":"play_records","rows":1}',
                '{"source":"spotify","timestamp":"2024-06-01 10:00:00","track_name":"Old","dropped":1}',
            ].join('\n')
        );
        await restoreSession(entry, await readManifest(entry));
        expect(
            await query("SELECT source, album_name FROM plays WHERE track_name = 'Old'")
        ).toEqual([{ source: 'spotify', albumName: null }]);
    });
});
