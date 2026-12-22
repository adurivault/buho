// The steps explorer's points against the real engine: each packet carries the
// gait readings taken inside its window, which is what lets walking speed and
// step length filter like any other dimension.
import { describe, it, expect, beforeEach } from 'vitest';
import { storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import { GAIT_READINGS_TABLE, STEP_PACKETS_TABLE, dropTable, insertRows } from '../db';
import type { GaitMetric, GaitReading } from '#lib/types/steps.ts';
import { getStepBasePoints, NOT_MEASURED } from './stepsQueries';

useHeadlessEngine();

const packet = (from: string, to: string, steps: number) => ({
    source: 'apple-health',
    start_timestamp: from,
    timestamp: to,
    date: to.slice(0, 10),
    steps,
    span_seconds: 600,
});

beforeEach(async () => {
    await dropTable('gait_readings');
    // A walk, then a sit.
    await storeColumns(STEP_PACKETS_TABLE, [
        packet('2024-05-01 10:00:00', '2024-05-01 10:10:00', 1100),
        packet('2024-05-01 14:00:00', '2024-05-01 14:10:00', 40),
    ]);
});

const gait = (timestamp: string, metric: GaitMetric, value: number): GaitReading => ({
    source: 'apple-health',
    timestamp,
    date: timestamp.slice(0, 10),
    metric,
    value,
});

describe('getStepBasePoints', () => {
    it('gives each packet the median of the gait readings taken in its window', async () => {
        await insertRows(GAIT_READINGS_TABLE, [
            gait('2024-05-01 10:02:00', 'walking_speed', 4.6),
            gait('2024-05-01 10:05:00', 'walking_speed', 5.2),
            gait('2024-05-01 10:08:00', 'walking_speed', 4.8),
            gait('2024-05-01 10:05:00', 'step_length', 72),
            // Outside every window: describes no packet.
            gait('2024-05-01 12:00:00', 'walking_speed', 6.4),
        ]);

        const [walk, sit] = await getStepBasePoints();

        expect(walk).toMatchObject({
            walkingSpeed: 4.8,
            stepLength: 72,
            fSpeed: '4.5–5',
            fStride: '70–80',
        });
        expect(sit).toMatchObject({
            walkingSpeed: null,
            stepLength: null,
            fSpeed: NOT_MEASURED,
            fStride: NOT_MEASURED,
        });
    });

    it('reads every packet as not measured when no export carried gait', async () => {
        const points = await getStepBasePoints();

        expect(points).toHaveLength(2);
        expect(points.every((p) => p.fSpeed === NOT_MEASURED && p.walkingSpeed === null)).toBe(
            true
        );
    });
});
