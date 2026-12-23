// The positions Explorer's points against the real DuckDB engine.
import { describe, it, expect, beforeAll } from 'vitest';
import { storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import { LOCATION_SEGMENTS_TABLE, query } from '../db';
import { getPositionBasePoints, patchGeoAttributes } from './positionsQueries';

useHeadlessEngine();

const segment = (timestamp: string, end: string, extra: Record<string, unknown> = {}) => ({
    source: 'google-timeline',
    timestamp,
    date: timestamp.slice(0, 10),
    end_timestamp: end,
    segment_type: 'stationary',
    lat: 10,
    lon: 20,
    duration_seconds: 3600,
    ...extra,
});

beforeAll(async () => {
    await storeColumns(LOCATION_SEGMENTS_TABLE, [
        // Stored out of order: the points come back in time order.
        segment('2024-03-02 09:00:00', '2024-03-02 10:00:00'),
        segment('2024-03-01 08:00:00', '2024-03-01 09:00:00', {
            semantic_type: 'Home',
            place_id: 'home',
        }),
        segment('2024-03-01 09:00:00', '2024-03-01 09:30:00', {
            segment_type: 'moving',
            activity_type: ' walking ',
            lat: 11,
            duration_seconds: 1800,
            distance_meters: 2000,
            speed_kmh: 4,
            azimuth_degrees: 90,
            altitude_m: 212.4,
        }),
    ]);
});

describe('getPositionBasePoints', () => {
    it('gives each segment its place in time, its facets and how long it held', async () => {
        const points = await getPositionBasePoints();
        expect(points.map((point) => point.at)).toEqual([
            '2024-03-01 08:00:00',
            '2024-03-01 09:00:00',
            '2024-03-02 09:00:00',
        ]);
        expect(points[0]).toMatchObject({
            x: Date.UTC(2024, 2, 1),
            y: 8,
            matched: true,
            dow: '5',
            year: '2024',
            fSegmentType: 'stationary',
            fActivityType: 'Unknown',
            fSemanticType: 'Home',
            fNovelty: 'New',
            placeId: 'home',
            mins: 60,
            distanceMeters: 0,
            country: 'Unknown',
            speedKmh: null,
            altitudeMeters: null,
            lat: 10,
            lon: 20,
        });
        expect(points[1]).toMatchObject({
            fActivityType: 'walking',
            distanceMeters: 2000,
            speedKmh: 4,
            azimuthDegrees: 90,
            altitudeMeters: 212.4,
        });
        // The same ~110 m cell as the first point.
        expect(points[2].fNovelty).toBe('Seen');
        expect(points.map((point) => point.presenceMins)).toEqual([60, 1440, 0]);
    });
});

describe('patchGeoAttributes', () => {
    it('writes the zones onto the points already held', async () => {
        const points = await getPositionBasePoints();
        const [first, second] = points;
        await query(
            "UPDATE location_segments SET country = 'Freedonia', nearest_city = 'Port' WHERE lat = 10"
        );
        await patchGeoAttributes(points);
        // The same objects: the map keeps its viewport, the constellation its quadtree.
        expect(points[0]).toBe(first);
        expect(first).toMatchObject({
            country: 'Freedonia',
            nearestCity: 'Port',
            region: 'Unknown',
        });
        expect(second.country).toBe('Unknown');
    });
});
