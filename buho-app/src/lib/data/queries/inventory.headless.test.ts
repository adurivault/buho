// Taking a source back out, on the real engine.
//
// Every table is shared by two or more exports, so a removal that forgets its
// scope takes a neighbour with it; and which recorder is read is a claim about
// the table as a whole, so removing the watch must bring back the phone points
// it hid. `MODULE_TABLES` is the thing under test: a column that does not hold what
// the parsers write would fail silently, deleting nothing.
import { beforeEach, describe, expect, it } from 'vitest';
import {
    GAIT_READINGS_TABLE,
    HEALTH_READINGS_TABLE,
    LOCATION_SEGMENTS_TABLE,
    MESSAGES_TABLE,
    PLAYS_TABLE,
    STEP_PACKETS_TABLE,
    query,
} from '#lib/data/db/index.ts';
import { scalar, storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import { getInventory, removeSource } from './inventory';

useHeadlessEngine();

beforeEach(async () => {
    for (const { table } of [
        PLAYS_TABLE,
        LOCATION_SEGMENTS_TABLE,
        MESSAGES_TABLE,
        STEP_PACKETS_TABLE,
        GAIT_READINGS_TABLE,
        HEALTH_READINGS_TABLE,
    ]) {
        await query(`DROP TABLE IF EXISTS ${table} CASCADE`);
    }
});

/** How many rows each source holds in each module, as the dialog lists them. */
const held = async () =>
    Object.fromEntries(
        (await getInventory()).map(({ id, holdings }) => [
            id,
            Object.fromEntries(holdings.map(({ module, rows }) => [module, rows])),
        ])
    );

describe('removing a source from a shared table', () => {
    it('takes one music service out, leaves the other and counts its plays again', async () => {
        await storeColumns(PLAYS_TABLE, [
            { source: 'deezer', timestamp: '2013-02-03 09:00:00', track_name: 'A' },
            { source: 'spotify', timestamp: '2024-05-01 10:00:00', track_name: 'A' },
            { source: 'spotify', timestamp: '2024-05-01 11:00:00', track_name: 'B' },
        ]);
        expect(await held()).toEqual({ spotify: { listening: 2 }, deezer: { listening: 1 } });

        expect(await removeSource('deezer')).toEqual(['listening']);

        expect(await held()).toEqual({ spotify: { listening: 2 } });
        expect(await scalar('SELECT COUNT(*) FROM plays WHERE is_first_play')).toBe(2);
    });

    it('takes one messaging service out and leaves the others', async () => {
        await storeColumns(
            MESSAGES_TABLE,
            ['messenger', 'whatsapp', 'instagram'].map((network) => ({ network, text: 'hello' }))
        );

        await removeSource('whatsapp');

        expect(Object.keys(await held()).sort()).toEqual(['instagram', 'messenger']);
    });
});

/**
 * Delete the watch and the phone points it covered are the only record left of
 * where you were. Leaving them hidden would punch a hole in the map exactly
 * where the removed source used to be, and nothing would look broken.
 */
describe('removing a positions provider', () => {
    beforeEach(() =>
        storeColumns(LOCATION_SEGMENTS_TABLE, [
            { source: 'google-timeline', timestamp: '2026-07-12 18:00:00' },
            { source: 'google-timeline', timestamp: '2026-07-12 18:29:00' },
            { source: 'garmin', timestamp: '2026-07-12 18:29:31' },
        ])
    );

    const visible = () => scalar('SELECT COUNT(*) FROM positions');

    it('brings the hidden phone points back once the watch is removed', async () => {
        expect(await visible()).toBe(2);

        await removeSource('garmin');

        expect(await scalar('SELECT COUNT(*) FROM location_segments')).toBe(2);
        expect(await visible()).toBe(2);
    });

    it('leaves the watch tracks alone when the phone history is removed', async () => {
        await removeSource('google-timeline');

        expect(await held()).toEqual({ garmin: { positions: 1 } });
        expect(await visible()).toBe(1);
    });
});

/** Garmin feeds several modules, so removing it reaches several tables. */
it('clears everything a source filled, and nothing else', async () => {
    const at = '2026-07-12 18:29:31';
    await storeColumns(LOCATION_SEGMENTS_TABLE, [
        { source: 'garmin', timestamp: at },
        { source: 'google-timeline', timestamp: at },
    ]);
    await storeColumns(STEP_PACKETS_TABLE, [
        { source: 'garmin', timestamp: at, steps: 412 },
        { source: 'apple-health', timestamp: at, steps: 380 },
    ]);
    await storeColumns(HEALTH_READINGS_TABLE, [
        { source: 'garmin', timestamp: at, metric: 'stress', value: 20 },
    ]);

    expect(await removeSource('garmin')).toEqual(['positions', 'steps', 'health']);

    expect(await held()).toEqual({
        'google-timeline': { positions: 1 },
        'apple-health': { steps: 1 },
    });
    expect(await scalar('SELECT COUNT(*) FROM health_readings')).toBe(0);
});
