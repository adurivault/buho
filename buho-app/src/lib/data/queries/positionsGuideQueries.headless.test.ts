// @vitest-environment node
//
// The Timeline guide's queries against the real DuckDB engine.
//
// The rows go in through the Timeline parser and the table's own staging spec,
// with one watch point beside them: a watch writes moving rows too, and none of
// what these queries count (visits, activity types, place ids) is its to give.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { LOCATION_SEGMENTS_TABLE, POSITIONS_VIEW_SQL } from '../db';
import { parseTimelineData } from '../sources/googleTimeline/parse';
import type { LocationSegment } from '#lib/types/positions.ts';
import {
    getDayPoints,
    getRandomPoint,
    getTimelineSummary,
    getZoneHours,
} from './positionsGuideQueries';
import { getSpeedDistribution } from './positionsQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

const visit = (start: string, end: string, placeID: string, semanticType: string) => ({
    startTime: start,
    endTime: end,
    visit: { topCandidate: { placeLocation: 'geo:45.0,5.0', placeID, semanticType } },
});

const activity = (start: string, end: string, type: string, meters: number) => ({
    startTime: start,
    endTime: end,
    activity: {
        start: 'geo:45.0,5.0',
        end: 'geo:45.01,5.01',
        distanceMeters: String(meters),
        topCandidate: { type },
    },
});

const TIMELINE = parseTimelineData([
    visit('2024-03-01T00:00:00.000+01:00', '2024-03-01T08:00:00.000+01:00', 'home', 'Home'),
    activity('2024-03-01T08:00:00.000+01:00', '2024-03-01T08:30:00.000+01:00', 'cycling', 5_000),
    {
        startTime: '2024-03-01T07:00:00.000Z',
        endTime: '2024-03-01T07:30:00.000Z',
        timelinePath: [
            { point: 'geo:45.000,5.000', durationMinutesOffsetFromStartTime: '0' },
            { point: 'geo:45.005,5.005', durationMinutesOffsetFromStartTime: '15' },
            { point: 'geo:45.010,5.010', durationMinutesOffsetFromStartTime: '30' },
        ],
    },
    visit('2024-03-01T08:30:00.000+01:00', '2024-03-01T12:30:00.000+01:00', 'cafe', 'Unknown'),
    activity('2024-03-01T12:30:00.000+01:00', '2024-03-01T13:00:00.000+01:00', 'walking', 2_000),
    visit('2024-03-02T09:00:00.000+01:00', '2024-03-02T10:00:00.000+01:00', 'cafe', 'Unknown'),
]);

const WATCH: LocationSegment = {
    ...TIMELINE[0],
    source: 'garmin',
    segmentType: 'moving',
    activityType: 'running',
    semanticType: null,
    placeId: null,
    durationSeconds: 3_600,
    speedKmh: 10,
};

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

    conn.query(`CREATE TABLE location_segments (${LOCATION_SEGMENTS_TABLE.schema})`);
    const rows = [...TIMELINE, WATCH].map(
        (segment) => LOCATION_SEGMENTS_TABLE.toRecord(segment) as Record<string, unknown>
    );
    const columns = Object.keys(rows[0]);
    conn.query(
        `INSERT INTO location_segments (${columns.join(', ')}) VALUES ${rows
            .map((row) => `(${columns.map((column) => literal(row[column])).join(', ')})`)
            .join(', ')}`
    );
    conn.query(POSITIONS_VIEW_SQL);
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

describe('getTimelineSummary', () => {
    it('counts each kind of entry, and the time in visits and in activities', async () => {
        const summary = await getTimelineSummary();
        expect(summary).toMatchObject({
            visits: 3,
            activities: 2,
            pathPoints: 3,
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
            visitHours: 13,
            activityHours: 1,
            places: 2,
            sources: ['garmin', 'google-timeline'],
        });
    });
});

describe('getDayPoints', () => {
    it("lists a day's points in order, leaving Google's visits and activities out", async () => {
        const points = await getDayPoints('2024-03-01');
        // The watch's fix at midnight, then the three path points; no visit, no activity.
        expect(points.map((point) => point.at.slice(11, 16))).toEqual([
            '00:00',
            '08:00',
            '08:15',
            '08:30',
        ]);
        expect(points[1].meters).toBeGreaterThan(0);
        expect(points[3].meters).toBeNull();
        expect(points[1].minute).toBeCloseTo(8 * 60);
    });

    it('has nothing for a day without points', async () => {
        expect(await getDayPoints('2024-03-02')).toEqual([]);
    });
});

describe('getRandomPoint', () => {
    it("draws one of the recorded points, never one of Google's visits or activities", async () => {
        for (let i = 0; i < 5; i++) {
            const point = await getRandomPoint();
            expect(point).not.toBeNull();
            expect(['00:00', '08:00', '08:15', '08:30']).toContain(point!.at.slice(11, 16));
            expect(point!.date).toBe(point!.at.slice(0, 10));
        }
    });
});

describe('getZoneHours', () => {
    it('has nothing before attribution has named the zones', async () => {
        expect(await getZoneHours()).toEqual([]);
    });

    it('adds up the time per zone once it has', async () => {
        conn.query(`
            UPDATE location_segments
            SET country = 'France', region = 'Auvergne-Rhône-Alpes', nearest_city = 'Valence'
            WHERE source = 'google-timeline'
        `);
        const zones = await getZoneHours();
        expect(zones).toHaveLength(1);
        expect(zones[0]).toMatchObject({
            country: 'France',
            region: 'Auvergne-Rhône-Alpes',
            department: null,
            city: 'Valence',
        });
        expect(zones[0].hours).toBeGreaterThan(13);
    });
});

describe('a window', () => {
    it('narrows every figure to its days', async () => {
        const all = await getTimelineSummary();
        const first = all.firstDate!;
        const range = { startDate: first, endDate: first };
        expect(await getTimelineSummary(range)).toMatchObject({
            firstDate: first,
            lastDate: first,
        });
        expect((await getRandomPoint(range))?.date).toBe(first);

        const hours = (rows: { hours: number }[]) => rows.reduce((sum, row) => sum + row.hours, 0);
        expect(hours(await getZoneHours(range))).toBeLessThanOrEqual(hours(await getZoneHours()));
        const never = { startDate: '1990-01-01', endDate: '1990-12-31' };
        expect(await getRandomPoint(never)).toBeNull();
        expect(await getZoneHours(never)).toEqual([]);
        expect((await getSpeedDistribution(never))?.totalLegs).toBe(0);
    });
});
