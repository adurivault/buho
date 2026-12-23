// Headless test of the replay's read against the real engine: each table is
// created from its own staging spec, and the fixtures are invented wall-clock
// strings, so nothing depends on the machine's timezone.
import { describe, it, expect, beforeEach } from 'vitest';
import { storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import { GOOGLE_ACTIVITY_TABLE, MESSAGES_TABLE, PLAYS_TABLE } from '../db';
import type { ModuleId } from '#lib/data/modules.ts';
import { REPLAY_KIND } from '#lib/calendar/replay.ts';
import { getReplayEvents } from './replayQueries';

const engine = useHeadlessEngine();

const loaded = (...modules: ModuleId[]): Record<ModuleId, boolean> => ({
    listening: modules.includes('listening'),
    positions: modules.includes('positions'),
    watching: modules.includes('watching'),
    messages: modules.includes('messages'),
    activity: modules.includes('activity'),
    steps: modules.includes('steps'),
    health: modules.includes('health'),
    photos: modules.includes('photos'),
});

const ms = (wallClock: string) => Date.parse(`${wallClock.replace(' ', 'T')}Z`);

beforeEach(async () => {
    await storeColumns(MESSAGES_TABLE, [
        { timestamp: '2025-03-10 08:30:00', date: '2025-03-10', direction: 'sent' },
        { timestamp: '2025-03-10 08:31:00', date: '2025-03-10', direction: 'received' },
        // Another year: the replay reads them all.
        { timestamp: '2023-07-14 22:00:00', date: '2023-07-14', direction: 'received' },
    ]);
    await storeColumns(PLAYS_TABLE, [
        { timestamp: '2025-03-10 08:00:00', date: '2025-03-10', ms_played: 180_000 },
        { timestamp: '2025-03-11 12:00:00', date: '2025-03-11', ms_played: null },
    ]);
    await storeColumns(GOOGLE_ACTIVITY_TABLE, [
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

        engine.sent.length = 0;
        expect((await getReplayEvents(loaded('positions'))).numRows).toBe(0);
        expect(engine.sent).toEqual([]);
    });
});
