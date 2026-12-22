// The steps view against the real engine: a phone and a watch count the same
// walk, and every read of step counts goes through the rule that keeps one of
// them per hour. Getting it wrong doubles a day, or loses the hours the watch
// spent on its charger.
import { beforeEach, describe, expect, it } from 'vitest';
import type { StepPacket } from '#lib/types/steps.ts';
import { useHeadlessEngine } from './headless.testutil';
import { STEP_PACKETS_TABLE, insertRows, query } from './index';
import { removeSource } from '../queries/inventory';

useHeadlessEngine();

beforeEach(async () => {
    await query('DROP TABLE IF EXISTS step_packets CASCADE');
});

const packet = (
    source: StepPacket['source'],
    start: string,
    end: string,
    steps: number,
    worn: boolean | null
): StepPacket => ({
    source,
    startTimestamp: start,
    timestamp: end,
    date: end.slice(0, 10),
    steps,
    worn,
    activeSeconds: null,
    spanSeconds: 600,
    distanceMeters: null,
    calories: null,
    cadenceSpm: null,
    intensity: null,
    runningSteps: 0,
    runningActiveSeconds: null,
});

/** A watch packet: worn when it measured a pulse, null without a sensor. */
const watch = (start: string, end: string, steps: number, worn: boolean | null) =>
    packet('garmin', start, end, steps, worn);

/** A phone packet: it can never tell whether it was carried. */
const phone = (start: string, end: string, steps: number) =>
    packet('apple-health', start, end, steps, null);

const store = (...packets: StepPacket[]) => insertRows(STEP_PACKETS_TABLE, packets);

/** What the view serves, hour by hour: `HH source steps`. */
async function held(): Promise<string[]> {
    const rows = await query<{ h: string; n: number }>(
        `SELECT strftime(timestamp, '%H') || ' ' || source AS h, SUM(steps) AS n
         FROM steps GROUP BY ALL ORDER BY h`
    );
    return rows.map(({ h, n }) => `${h} ${n}`);
}

const D = '2026-07-12';

describe('the steps view', () => {
    it('gives an hour the watch was worn to the watch, whatever the phone counted', async () => {
        await store(
            watch(`${D} 08:00:00`, `${D} 08:20:00`, 900, true),
            phone(`${D} 08:00:00`, `${D} 08:10:00`, 600),
            phone(`${D} 08:10:00`, `${D} 08:20:00`, 400)
        );

        expect(await held()).toEqual(['08 garmin 900']);
    });

    it('gives an hour the watch sat off the wrist to the phone', async () => {
        await store(
            // 10:00: on the desk, still writing its counters. 12:00: nobody else.
            watch(`${D} 10:00:00`, `${D} 10:50:00`, 30, false),
            phone(`${D} 10:05:00`, `${D} 10:15:00`, 1500),
            watch(`${D} 12:00:00`, `${D} 12:40:00`, 20, false)
        );

        expect(await held()).toEqual(['10 apple-health 1500', '12 garmin 20']);
    });

    it('counts the watch worn for every hour a window with a pulse spans', async () => {
        await store(
            // One packet at rest from 09:10 to 11:05, a pulse in it: worn at 10:00 too.
            watch(`${D} 09:10:00`, `${D} 11:05:00`, 40, true),
            phone(`${D} 10:20:00`, `${D} 10:30:00`, 300)
        );

        expect(await held()).toEqual(['11 garmin 40']);
    });

    it('falls back on the watch when it cannot tell either', async () => {
        await store(
            // A watch without a heart-rate sensor: no better than the phone, so the
            // order between recorders decides.
            watch(`${D} 08:00:00`, `${D} 08:20:00`, 700, null),
            phone(`${D} 08:00:00`, `${D} 08:10:00`, 900)
        );

        expect(await held()).toEqual(['08 garmin 700']);
    });

    it('gives an hour back when the export holding it is removed', async () => {
        await store(
            watch(`${D} 08:00:00`, `${D} 08:20:00`, 900, true),
            phone(`${D} 08:00:00`, `${D} 08:10:00`, 600)
        );
        expect(await held()).toEqual(['08 garmin 900']);

        await removeSource('garmin');

        expect(await held()).toEqual(['08 apple-health 600']);
    });

    it('serves a single recorder untouched', async () => {
        await store(
            phone(`${D} 08:00:00`, `${D} 08:10:00`, 600),
            phone(`${D} 08:10:00`, `${D} 08:20:00`, 200)
        );

        expect(await held()).toEqual(['08 apple-health 800']);
    });
});
