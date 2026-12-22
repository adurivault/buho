// @vitest-environment node
//
// The health guide's queries against the real DuckDB engine. Readings go in
// as the importer stores them, local wall-clock strings, through the table's
// own staging spec.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { HEALTH_READINGS_TABLE } from '../db/health';
import type { HealthMetric, HealthReading } from '#lib/types/health.ts';
import {
    getDayReadings,
    getHealthDays,
    getHealthSummary,
    getHeartExtremes,
} from './healthGuideQueries';
import { getHealthMetrics } from './healthQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/db/index.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/data/db/index.ts')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

const reading = (metric: HealthMetric, at: string, value: number): HealthReading => ({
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

beforeAll(async () => {
    ({ db, conn } = await openHeadlessDuckDB());
    runQuery.mockImplementation(headlessQuery(conn));

    conn.query(`CREATE TABLE health_readings (${HEALTH_READINGS_TABLE.schema})`);
    conn.query(
        `INSERT INTO health_readings (timestamp, date, metric, value) VALUES ${READINGS.map(
            (r) => `('${r.timestamp}', '${r.date}', '${r.metric}', ${r.value})`
        ).join(', ')}`
    );
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

describe('getHealthSummary', () => {
    it('gives each signal its count, its median and how often it was written', async () => {
        const summary = await getHealthSummary();
        expect(summary).toMatchObject({
            days: 2,
            spanDays: 2,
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
        expect(await getHealthDays()).toEqual([
            { date: '2024-03-01', readings: 9 },
            { date: '2024-03-02', readings: 1 },
        ]);
    });
});

describe('getDayReadings', () => {
    it("reads one day's readings, every signal, on the day's clock", async () => {
        const day = await getDayReadings('2024-03-01');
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
        const day = await getDayReadings("2024-03-02' OR '1'='1");
        expect(day.every((r) => r.minute === 480)).toBe(true);
        expect(day).toHaveLength(1);
    });
});

describe('getHeartExtremes', () => {
    it('finds the highest and the lowest heart rate, with when each was read', async () => {
        expect(await getHeartExtremes()).toEqual({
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
        const summary = await getHealthSummary(range);
        expect(summary.firstDate).toBe('2024-03-02');
        expect(summary.lastDate).toBe('2024-03-02');
        expect(summary.signals.reduce((sum, signal) => sum + signal.readings, 0)).toBe(1);
        expect(await getHeartExtremes(range)).toMatchObject({ high: 58, low: 58 });
        expect((await getHealthMetrics(range)).map((one) => one.readings)).toEqual([1]);
    });
});
