// @vitest-environment node
//
// The steps guide's queries against the real DuckDB engine. Packets go in as
// the importer stores them, through the table's own staging spec: a watch's,
// one of them across midnight, and a phone's that every query must leave out.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { STEP_PACKETS_TABLE } from '../db/steps';
import type { StepPacket } from '#lib/types/steps.ts';
import {
    getCadenceBands,
    getDayPackets,
    getStepDays,
    getStepPoints,
    getStepWeekHours,
    getStepsSummary,
} from './stepsGuideQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/db/index.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/data/db/index.ts')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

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

const literal = (value: unknown) =>
    value === null || value === undefined
        ? 'NULL'
        : typeof value === 'string'
          ? `'${value.replace(/'/g, "''")}'`
          : typeof value === 'boolean'
            ? String(value).toUpperCase()
            : String(value);

beforeAll(async () => {
    ({ db, conn } = await openHeadlessDuckDB());
    runQuery.mockImplementation(headlessQuery(conn));

    conn.query(`CREATE TABLE step_packets (${STEP_PACKETS_TABLE.schema})`);
    const records = PACKETS.map((p) => STEP_PACKETS_TABLE.toRecord(p) as Record<string, unknown>);
    const columns = Object.keys(records[0]);
    conn.query(
        `INSERT INTO step_packets (${columns.join(', ')}) VALUES ${records
            .map((record) => `(${columns.map((column) => literal(record[column])).join(', ')})`)
            .join(', ')}`
    );
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

describe('getStepsSummary', () => {
    it("adds up the watch's packets, and names the other exports", async () => {
        expect(await getStepsSummary()).toEqual({
            packets: 4,
            steps: 5650,
            runningSteps: 4620,
            activeSeconds: 2250,
            distanceMeters: 4630,
            days: 2,
            spanDays: 2,
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
            // Only the run was active for half its window.
            movingSpanSeconds: 1800,
            restingSpanSeconds: 1200,
            otherSources: ['apple-health'],
        });
    });
});

describe('getStepDays', () => {
    it('counts the steps of each day, the phone left out', async () => {
        expect(await getStepDays()).toEqual([
            { date: '2024-03-01', steps: 5600 },
            { date: '2024-03-02', steps: 50 },
        ]);
    });
});

describe('getDayPackets', () => {
    it('lays out a day of windows on its own clock', async () => {
        expect(await getDayPackets('2024-03-01')).toEqual([
            { start: 405, end: 420, steps: 600, runningSteps: 0, activeSeconds: 300 },
            { start: 420, end: 450, steps: 4800, runningSteps: 4620, activeSeconds: 1800 },
            { start: 450, end: 720, steps: 200, runningSteps: 0, activeSeconds: 120 },
        ]);
    });

    it('opens a window from the day before at midnight', async () => {
        expect(await getDayPackets('2024-03-02')).toEqual([
            { start: 0, end: 10, steps: 50, runningSteps: 0, activeSeconds: 30 },
        ]);
    });
});

describe('getStepPoints', () => {
    it("places each of the watch's windows, with its steps", async () => {
        const points = await getStepPoints();
        expect(points).toHaveLength(4);
        expect(points[1]).toMatchObject({
            x: Date.UTC(2024, 2, 1),
            y: 7.5,
            metadata: { steps: 4800, runningSteps: 4620, started: '2024-03-01 07:00:00' },
        });
    });
});

describe('getCadenceBands', () => {
    it('sorts the steps by how fast they came', async () => {
        expect(await getCadenceBands()).toEqual([
            { band: 2, steps: 850, runningSteps: 0 },
            { band: 4, steps: 4800, runningSteps: 4620 },
        ]);
    });
});

describe('getStepWeekHours', () => {
    it("adds up the watch's steps by weekday and the hour of each window's middle", async () => {
        // 1 March 2024 was a Friday. The window across midnight has its middle
        // on the stroke of it, on the Saturday.
        expect(await getStepWeekHours()).toEqual([
            { dow: 5, hour: 6, steps: 600 },
            { dow: 5, hour: 7, steps: 4800 },
            { dow: 5, hour: 9, steps: 200 },
            { dow: 6, hour: 0, steps: 50 },
        ]);
    });
});

describe('a window', () => {
    it('narrows every figure to its days, and splits the whole without a loss', async () => {
        const all = await getStepsSummary();
        const days = await getStepDays();
        const cut = days[0].date;
        const range = { startDate: cut, endDate: cut };
        const one = await getStepsSummary(range);
        expect(one).toMatchObject({ steps: days[0].steps, days: 1, firstDate: cut, lastDate: cut });
        expect(one.steps).toBeLessThan(all.steps);

        const points = await getStepPoints(range);
        expect(points.length).toBeGreaterThan(0);
        expect(points.every((point) => String(point.metadata.at).startsWith(cut))).toBe(true);
        const week = await getStepWeekHours(range);
        expect(week.reduce((sum, cell) => sum + cell.steps, 0)).toBe(days[0].steps);
        const bands = await getCadenceBands(range);
        expect(bands.reduce((sum, band) => sum + band.steps, 0)).toBeLessThanOrEqual(days[0].steps);
    });
});
