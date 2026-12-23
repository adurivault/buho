// The health guide's queries against the real DuckDB engine. Readings go in
// as the importer stores them, local wall-clock strings, through the table's
// own staging spec.
import { describe, it, expect, beforeAll } from 'vitest';
import { useHeadlessEngine } from '../db/headless.testutil';
import { HEALTH_READINGS_TABLE, SLEEP_STRETCHES_TABLE, insertRows } from '../db';
import type { HealthMetric, HealthReading } from '#lib/types/health.ts';
import type { SleepStage, SleepStretch } from '#lib/types/sleep.ts';
import {
    getDayReadings,
    getHealthDays,
    getHealthSummary,
    getHeartExtremes,
    getNightEnding,
    getNightsSummary,
} from './healthGuideQueries';
import { getHealthMetrics } from './healthQueries';

useHeadlessEngine();

const reading = (metric: HealthMetric, at: string, value: number): HealthReading => ({
    source: 'garmin',
    timestamp: at,
    date: at.slice(0, 10),
    metric,
    value,
});

const READINGS: HealthReading[] = [
    // A heart rate every two minutes, then the next morning: the night is no rhythm.
    reading('heart_rate', '2024-03-01 08:00:00', 60),
    reading('heart_rate', '2024-03-01 08:02:00', 62),
    reading('heart_rate', '2024-03-01 08:04:00', 100),
    reading('heart_rate', '2024-03-02 08:00:00', 58),
    // Stress every three minutes.
    reading('stress', '2024-03-01 08:00:00', 25),
    reading('stress', '2024-03-01 08:03:00', 26),
    reading('stress', '2024-03-01 08:06:00', 75),
    reading('stress', '2024-03-01 08:09:00', 76),
    reading('respiration', '2024-03-01 08:00:00', 14),
    reading('respiration', '2024-03-01 08:04:00', 15),
];

/** A ring on the same finger as the watch: none of it is for the Garmin guide. */
const RING: HealthReading[] = [
    { ...reading('hrv_rmssd', '2024-03-04 23:50:00', 40), source: 'oura' },
    { ...reading('hrv_rmssd', '2024-03-05 00:20:00', 52), source: 'oura' },
    { ...reading('hrv_rmssd', '2024-03-05 15:00:00', 90), source: 'oura' },
];

const stretch = (night: string, stage: SleepStage, from: string, to: string): SleepStretch => ({
    source: 'oura',
    timestamp: from,
    date: from.slice(0, 10),
    endTimestamp: to,
    stage,
    night,
    sleptMinutes: stage === 'awake' ? 0 : (Date.parse(`${to}Z`) - Date.parse(`${from}Z`)) / 60_000,
});

const NIGHT = '2024-03-04 23:30:00';
const NAP = '2024-03-05 14:00:00';
const NIGHTS: SleepStretch[] = [
    stretch(NIGHT, 'light', NIGHT, '2024-03-05 00:30:00'),
    stretch(NIGHT, 'awake', '2024-03-05 00:30:00', '2024-03-05 00:40:00'),
    stretch(NIGHT, 'deep', '2024-03-05 00:40:00', '2024-03-05 02:40:00'),
    stretch(NAP, 'light', NAP, '2024-03-05 14:20:00'),
];

beforeAll(async () => {
    await insertRows(HEALTH_READINGS_TABLE, [...READINGS, ...RING]);
    await insertRows(SLEEP_STRETCHES_TABLE, NIGHTS);
});

describe('getHealthSummary', () => {
    it('gives each signal its count, its median and how often it was written', async () => {
        const summary = await getHealthSummary('garmin');
        expect(summary).toMatchObject({
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
        });
        const byMetric = Object.fromEntries(summary.signals.map((s) => [s.metric, s]));
        expect(byMetric.heart_rate).toEqual({
            metric: 'heart_rate',
            readings: 4,
            median: 61,
            everySeconds: 120,
        });
        expect(byMetric.stress).toMatchObject({ readings: 4, median: 50.5, everySeconds: 180 });
        expect(byMetric.respiration).toMatchObject({ readings: 2, everySeconds: 240 });
    });
});

describe('getHealthDays', () => {
    it('counts the readings of each day', async () => {
        expect(await getHealthDays('garmin')).toEqual([
            { date: '2024-03-01', value: 9 },
            { date: '2024-03-02', value: 1 },
        ]);
    });
});

describe('the nights', () => {
    it('are counted on the day they ended, one each beside the readings', async () => {
        expect(await getHealthDays('oura')).toEqual([
            { date: '2024-03-04', value: 1 },
            { date: '2024-03-05', value: 4 },
        ]);
    });

    it('add up to a typical one and to the minutes of each stage', async () => {
        expect(await getNightsSummary('oura')).toEqual({
            nights: 2,
            medianSlept: 100,
            stages: [
                { stage: 'awake', minutes: 10 },
                { stage: 'deep', minutes: 120 },
                { stage: 'light', minutes: 80 },
            ],
        });
        expect(await getNightsSummary('garmin')).toEqual({
            nights: 0,
            medianSlept: null,
            stages: [],
        });
    });

    it('are read one at a time, the longest of the day, with its variability', async () => {
        const [night] = await getNightEnding('oura', '2024-03-05');
        expect(night).toEqual({
            start: -30,
            end: 160,
            stretches: [
                { stage: 'light', start: -30, end: 30 },
                { stage: 'awake', start: 30, end: 40 },
                { stage: 'deep', start: 40, end: 160 },
            ],
            variability: [
                { minute: -10, value: 40 },
                { minute: 20, value: 52 },
            ],
        });
        expect(await getNightEnding('oura', '2024-03-04')).toEqual([]);
        expect(await getNightEnding('garmin', '2024-03-05')).toEqual([]);
    });
});

describe('getDayReadings', () => {
    it("reads one day's readings, every signal, on the day's clock", async () => {
        const day = await getDayReadings('garmin', '2024-03-01');
        expect(day).toHaveLength(9);
        expect(
            day.filter((r) => r.metric === 'heart_rate').map((r) => [r.minute, r.value])
        ).toEqual([
            [480, 60],
            [482, 62],
            [484, 100],
        ]);
    });

    it('binds the date as a value', async () => {
        const day = await getDayReadings('garmin', "2024-03-02' OR '1'='1");
        expect(day.every((r) => r.minute === 480)).toBe(true);
        expect(day).toHaveLength(1);
    });
});

describe('getHeartExtremes', () => {
    it('finds the highest and the lowest heart rate, with when each was read', async () => {
        expect(await getHeartExtremes('garmin')).toEqual({
            high: 100,
            highAt: '2024-03-01 08:04:00',
            low: 58,
            lowAt: '2024-03-02 08:00:00',
        });
    });
});

describe('a window', () => {
    const range = { startDate: '2024-03-02', endDate: '2024-03-02' };

    it('narrows every figure to its days', async () => {
        const summary = await getHealthSummary('garmin', range);
        expect(summary.firstDate).toBe('2024-03-02');
        expect(summary.lastDate).toBe('2024-03-02');
        expect(summary.signals.reduce((sum, signal) => sum + signal.readings, 0)).toBe(1);
        expect(await getHeartExtremes('garmin', range)).toMatchObject({ high: 58, low: 58 });
        expect((await getHealthMetrics(range, 'garmin')).map((one) => one.readings)).toEqual([1]);
    });
});
