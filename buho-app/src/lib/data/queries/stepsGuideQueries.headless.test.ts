// The steps guide's queries against the real DuckDB engine. Packets go in as
// the importer stores them, through the table's own staging spec: a watch's,
// one of them across midnight, and a phone's that every query must leave out.
import { describe, it, expect, beforeAll } from 'vitest';
import { useHeadlessEngine } from '../db/headless.testutil';
import { GAIT_READINGS_TABLE, STEP_PACKETS_TABLE, insertRows } from '../db';
import type { GaitReading, StepPacket } from '#lib/types/steps.ts';
import {
    getCadenceBands,
    getDayPackets,
    getGaitSummary,
    getStepDays,
    getStepWeekHours,
    getStepsSummary,
    getWalkingSpeeds,
} from './stepsGuideQueries';

useHeadlessEngine();

const packet = (
    start: string,
    end: string,
    steps: number,
    rest: Partial<StepPacket> = {}
): StepPacket => ({
    source: 'garmin',
    timestamp: end,
    date: end.slice(0, 10),
    startTimestamp: start,
    steps,
    activeSeconds: null,
    spanSeconds: (Date.parse(end.replace(' ', 'T')) - Date.parse(start.replace(' ', 'T'))) / 1000,
    distanceMeters: null,
    calories: null,
    cadenceSpm: null,
    intensity: null,
    runningSteps: 0,
    runningActiveSeconds: null,
    worn: true,
    ...rest,
});

const PACKETS: StepPacket[] = [
    // A stroll: active for a third of its quarter-hour.
    packet('2024-03-01 06:45:00', '2024-03-01 07:00:00', 600, {
        activeSeconds: 300,
        distanceMeters: 450,
        cadenceSpm: 120,
    }),
    // A run, the whole half hour.
    packet('2024-03-01 07:00:00', '2024-03-01 07:30:00', 4800, {
        activeSeconds: 1800,
        distanceMeters: 4000,
        cadenceSpm: 160,
        runningSteps: 4620,
    }),
    // A morning at a desk, written once.
    packet('2024-03-01 07:30:00', '2024-03-01 12:00:00', 200, {
        activeSeconds: 120,
        distanceMeters: 150,
        cadenceSpm: 100,
    }),
    // Across midnight: it belongs to the day it closes in.
    packet('2024-03-01 23:50:00', '2024-03-02 00:10:00', 50, {
        activeSeconds: 30,
        distanceMeters: 30,
        cadenceSpm: 100,
    }),
    // A phone, which this guide does not read.
    packet('2024-03-01 08:50:00', '2024-03-01 09:00:00', 900, {
        source: 'apple-health',
        worn: null,
        runningSteps: null,
    }),
];

beforeAll(() => insertRows(STEP_PACKETS_TABLE, PACKETS));

describe('getStepsSummary', () => {
    it("adds up the watch's packets, and names the other exports", async () => {
        expect(await getStepsSummary('garmin')).toEqual({
            packets: 4,
            steps: 5650,
            runningSteps: 4620,
            activeSeconds: 2250,
            distanceMeters: 4630,
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
            spanSeconds: 1500,
            // Only the run was active for half its window.
            movingSpanSeconds: 1800,
            restingSpanSeconds: 1200,
        });
    });
});

describe('getStepDays', () => {
    it('counts the steps of each day, the phone left out', async () => {
        expect(await getStepDays('garmin')).toEqual([
            { date: '2024-03-01', value: 5600 },
            { date: '2024-03-02', value: 50 },
        ]);
    });
});

describe('getDayPackets', () => {
    it('lays out a day of windows on its own clock', async () => {
        expect(await getDayPackets('garmin', '2024-03-01')).toEqual([
            { start: 405, end: 420, steps: 600, runningSteps: 0, activeSeconds: 300 },
            { start: 420, end: 450, steps: 4800, runningSteps: 4620, activeSeconds: 1800 },
            { start: 450, end: 720, steps: 200, runningSteps: 0, activeSeconds: 120 },
        ]);
    });

    it('opens a window from the day before at midnight', async () => {
        expect(await getDayPackets('garmin', '2024-03-02')).toEqual([
            { start: 0, end: 10, steps: 50, runningSteps: 0, activeSeconds: 30 },
        ]);
    });
});

describe('getCadenceBands', () => {
    it('sorts the steps by how fast they came', async () => {
        expect(await getCadenceBands('garmin')).toEqual([
            { band: 2, steps: 850, runningSteps: 0 },
            { band: 4, steps: 4800, runningSteps: 4620 },
        ]);
    });
});

describe('getStepWeekHours', () => {
    it("adds up the watch's steps by weekday and the hour of each window's middle", async () => {
        // 1 March 2024 was a Friday. The window across midnight has its middle
        // on the stroke of it, on the Saturday.
        expect(await getStepWeekHours('garmin')).toEqual([
            { dow: 5, hour: 6, value: 600 },
            { dow: 5, hour: 7, value: 4800 },
            { dow: 5, hour: 9, value: 200 },
            { dow: 6, hour: 0, value: 50 },
        ]);
    });
});

describe('a window', () => {
    it('narrows every figure to its days, and splits the whole without a loss', async () => {
        const all = await getStepsSummary('garmin');
        const days = await getStepDays('garmin');
        const cut = days[0].date;
        const range = { startDate: cut, endDate: cut };
        const one = await getStepsSummary('garmin', range);
        expect(one).toMatchObject({ steps: days[0].value, firstDate: cut, lastDate: cut });
        expect(one.steps).toBeLessThan(all.steps);

        const week = await getStepWeekHours('garmin', range);
        expect(week.reduce((sum, cell) => sum + cell.value, 0)).toBe(days[0].value);
        const bands = await getCadenceBands('garmin', range);
        expect(bands.reduce((sum, band) => sum + band.steps, 0)).toBeLessThanOrEqual(days[0].value);
    });
});

describe("a phone's own packets", () => {
    it('are read apart from the watch’s, with no word of running', async () => {
        expect(await getStepsSummary('apple-health')).toMatchObject({
            packets: 1,
            steps: 900,
            runningSteps: 0,
            spanSeconds: 600,
            movingSpanSeconds: null,
        });
        expect(await getDayPackets('apple-health', '2024-03-01')).toEqual([
            { start: 530, end: 540, steps: 900, runningSteps: 0, activeSeconds: 0 },
        ]);
    });
});

describe('how a phone says you walk', () => {
    it('has nothing to say while no walk was measured', async () => {
        expect(await getGaitSummary()).toEqual({});
        expect(await getWalkingSpeeds()).toEqual([]);
    });

    it('takes the middle of each measure, and sorts the walks by speed', async () => {
        const reading = (
            time: string,
            metric: GaitReading['metric'],
            value: number
        ): GaitReading => ({
            source: 'apple-health',
            timestamp: `2024-03-01 ${time}`,
            date: '2024-03-01',
            metric,
            value,
        });
        await insertRows(GAIT_READINGS_TABLE, [
            reading('08:51:00', 'walking_speed', 4.5),
            reading('08:52:00', 'walking_speed', 4.9),
            reading('08:53:00', 'walking_speed', 5.2),
            reading('08:51:00', 'step_length', 70),
        ]);
        expect(await getGaitSummary()).toEqual({
            walking_speed: { readings: 3, median: 4.9 },
            step_length: { readings: 1, median: 70 },
        });
        expect(await getWalkingSpeeds()).toEqual([
            { from: 4.5, readings: 2 },
            { from: 5, readings: 1 },
        ]);
        expect(await getWalkingSpeeds({ startDate: '2024-03-02', endDate: '2024-03-02' })).toEqual(
            []
        );
    });
});
