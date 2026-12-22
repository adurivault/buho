// @vitest-environment node
//
// The positions guides' questions about recorded tracks — a watch's, Strava's,
// Arc's — against the real DuckDB engine. The table keeps fixes, not
// activities, so the outings are found again from the gaps between them.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { LOCATION_SEGMENTS_TABLE } from '../db';
import type { LocationSegment } from '#lib/types/positions.ts';
import {
    getOutings,
    getSegmentsBySource,
    getTrackDayPoints,
    getTrackDays,
    getTrackSpeeds,
    getTrackSummary,
} from './positionsGuideQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

/** One fix, lasting until the next: a kilometre in five minutes unless told otherwise. */
function fix(
    source: LocationSegment['source'],
    at: string,
    sport: string,
    extra: Partial<LocationSegment> = {}
): LocationSegment {
    const start = new Date(at.replace(' ', 'T'));
    const end = new Date(start.getTime() + 300_000);
    const stamp = (date: Date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:00`;
    return {
        source,
        timestamp: at,
        date: at.slice(0, 10),
        endTimestamp: stamp(end),
        durationSeconds: 300,
        lat: 45,
        lon: 5,
        segmentType: 'moving',
        activityType: sport,
        semanticType: null,
        placeId: null,
        distanceMeters: 1_000,
        speedKmh: 12,
        azimuthDegrees: null,
        altitudeMeters: 200,
        heartRate: 140,
        cadenceSpm: null,
        ...extra,
    };
}

const SEGMENTS: LocationSegment[] = [
    // A run of three fixes, then a ride the same evening, then a run the next day.
    fix('garmin', '2024-03-01 08:00:00', 'running'),
    fix('garmin', '2024-03-01 08:05:00', 'running', { heartRate: 150 }),
    fix('garmin', '2024-03-01 08:10:00', 'running', { heartRate: 160 }),
    fix('garmin', '2024-03-01 18:00:00', 'cycling', { speedKmh: 25, heartRate: null }),
    fix('garmin', '2024-03-01 18:05:00', 'cycling', { speedKmh: 25, heartRate: null }),
    fix('garmin', '2024-03-02 07:00:00', 'running', { speedKmh: 11 }),
    // Arc: a visit, then a walk.
    {
        ...fix('arc', '2024-03-01 09:00:00', 'walking'),
        segmentType: 'stationary',
        activityType: null,
        placeId: 'cafe',
        durationSeconds: 3_600,
        distanceMeters: null,
        speedKmh: null,
        altitudeMeters: null,
        heartRate: null,
    },
    fix('arc', '2024-03-01 10:00:00', 'walking', { speedKmh: 5, heartRate: null }),
    fix('arc', '2024-03-01 10:05:00', 'walking', { speedKmh: 5, heartRate: null }),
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

    conn.query(`CREATE TABLE location_segments (${LOCATION_SEGMENTS_TABLE.schema})`);
    const rows = SEGMENTS.map(
        (segment) => LOCATION_SEGMENTS_TABLE.toRecord(segment) as Record<string, unknown>
    );
    const columns = Object.keys(rows[0]);
    conn.query(
        `INSERT INTO location_segments (${columns.join(', ')}) VALUES ${rows
            .map((row) => `(${columns.map((column) => literal(row[column])).join(', ')})`)
            .join(', ')}`
    );
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

describe('getTrackSummary', () => {
    it('adds up one source’s fixes, and finds its outings again', async () => {
        expect(await getTrackSummary('garmin')).toMatchObject({
            points: 6,
            visits: 0,
            outings: 3,
            days: 2,
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
            km: 6,
            movingHours: 0.5,
            withHeart: 4,
            withAltitude: 6,
        });
    });

    it('counts Arc’s visits apart from its fixes', async () => {
        expect(await getTrackSummary('arc')).toMatchObject({
            points: 2,
            visits: 1,
            places: 1,
            outings: 1,
            km: 2,
        });
    });

    it('has nothing for a source with no rows', async () => {
        expect(await getTrackSummary('strava')).toMatchObject({ points: 0, outings: 0, km: 0 });
    });
});

describe('getOutings', () => {
    it('splits on a long gap and on a change of sport', async () => {
        const outings = await getOutings('garmin');
        expect(outings.map(({ start, sport, km, points }) => [start, sport, km, points])).toEqual([
            ['2024-03-01 08:00:00', 'running', 3, 3],
            ['2024-03-01 18:00:00', 'cycling', 2, 2],
            ['2024-03-02 07:00:00', 'running', 1, 1],
        ]);
        expect(outings[0].heart).toBe(150);
        expect(outings[1].heart).toBeNull();
        expect(outings[0].end).toBe('2024-03-01 08:15:00');
    });
});

describe('getTrackDayPoints', () => {
    it('lists one day of one source in order, its visits marked', async () => {
        const points = await getTrackDayPoints('arc', '2024-03-01');
        expect(points.map((point) => [point.at.slice(11, 16), point.stationary])).toEqual([
            ['09:00', true],
            ['10:00', false],
            ['10:05', false],
        ]);
        expect(points[1]).toMatchObject({ kmh: 5, meters: 1_000, city: null });
    });
});

describe('getTrackDays and getTrackSpeeds', () => {
    it('adds up the kilometres of each day', async () => {
        expect(await getTrackDays('garmin')).toEqual([
            { date: '2024-03-01', km: 5, points: 5 },
            { date: '2024-03-02', km: 1, points: 1 },
        ]);
    });

    it('bins one source’s fixes by speed', async () => {
        const speeds = await getTrackSpeeds('garmin');
        expect(speeds?.totalLegs).toBe(6);
        expect(speeds?.bins[12]).toBe(3);
        expect(speeds?.bins[25]).toBe(2);
        expect(speeds?.medianKmh).toBe(12);
    });
});

describe('getSegmentsBySource', () => {
    it('counts the rows of each source', async () => {
        const counts = await getSegmentsBySource();
        expect(counts.sort((a, b) => a.source.localeCompare(b.source))).toEqual([
            { source: 'arc', rows: 3 },
            { source: 'garmin', rows: 6 },
        ]);
    });
});

describe('a window', () => {
    it('narrows every figure to its days', async () => {
        const range = { startDate: '2024-03-01', endDate: '2024-03-01' };
        expect(await getTrackSummary('garmin', range)).toMatchObject({
            points: 5,
            outings: 2,
            days: 1,
            km: 5,
            lastDate: '2024-03-01',
        });
        expect((await getOutings('garmin', range)).map((outing) => outing.km)).toEqual([3, 2]);
        const whole = (await getTrackSpeeds('garmin'))!.totalLegs;
        expect((await getTrackSpeeds('garmin', range))!.totalLegs).toBeLessThan(whole);
    });
});
