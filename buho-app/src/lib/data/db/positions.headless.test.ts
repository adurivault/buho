// Which recorder is read, minute by minute, on the real engine.
import { beforeEach, describe, expect, it } from 'vitest';
import { scalar, useHeadlessEngine } from './headless.testutil';
import { LOCATION_SEGMENTS_TABLE, insertRows, query } from './index';
import { removeSource } from '../queries/inventory';
import type { LocationSegment } from '#lib/types/positions.ts';

useHeadlessEngine();

function segment(
    source: LocationSegment['source'],
    timestamp: string,
    lat: number,
    lon: number,
    extra: Partial<LocationSegment> = {}
): LocationSegment {
    return {
        source,
        timestamp,
        date: timestamp.slice(0, 10),
        endTimestamp: timestamp,
        durationSeconds: 60,
        lat,
        lon,
        segmentType: 'moving',
        activityType: source === 'garmin' ? 'running' : 'walking',
        semanticType: null,
        placeId: null,
        distanceMeters: 12,
        speedKmh: 10,
        azimuthDegrees: 90,
        altitudeMeters: null,
        heartRate: null,
        cadenceSpm: null,
        ...extra,
    };
}

const TIMELINE = [
    segment('google-timeline', '2026-07-12 08:00:00', 48.8566, 2.3522),
    segment('google-timeline', '2026-07-12 08:01:00', 48.857, 2.3525),
];

const importSegments = (batch: LocationSegment[]) => insertRows(LOCATION_SEGMENTS_TABLE, batch);

beforeEach(async () => {
    await query('DROP TABLE IF EXISTS location_segments CASCADE');
});

it('keeps a stationary watch’s successive seconds', async () => {
    await await importSegments([
        segment('garmin', '2026-07-12 18:29:31', 46.8999, 6.9299),
        segment('garmin', '2026-07-12 18:29:32', 46.8999, 6.9299),
    ]);

    expect(await scalar('SELECT COUNT(*) FROM location_segments')).toBe(2);
});

/**
 * Two providers record the same life at different resolutions. Stacking them raw
 * gives a timeline saying you were in two places at once, so the data layer
 * resolves the overlap once — minute by minute, watch wins — and every view
 * reads the result through the `positions` view.
 */
describe('provider precedence', () => {
    /** Who the view reads, in order. */
    const active = async () =>
        (await query<{ source: string }>('SELECT source FROM positions ORDER BY timestamp')).map(
            (row) => row.source
        );

    it('drops a phone point for a minute the watch was recording', async () => {
        await importSegments([
            segment('google-timeline', '2026-07-12 18:29:00', 48.85, 2.35),
            segment('garmin', '2026-07-12 18:29:31', 46.89, 6.92),
        ]);

        expect(await active()).toEqual(['garmin']);
    });

    /** The whole point: the timeline stays continuous around the activity. */
    it('keeps the phone either side of a recorded stretch', async () => {
        await importSegments([
            segment('google-timeline', '2026-07-12 18:00:00', 48.85, 2.35),
            segment('google-timeline', '2026-07-12 18:29:00', 48.86, 2.36),
            segment('garmin', '2026-07-12 18:29:31', 46.89, 6.92),
            segment('garmin', '2026-07-12 18:30:05', 46.89, 6.93),
            segment('google-timeline', '2026-07-12 19:00:00', 48.87, 2.37),
        ]);

        expect(await active()).toEqual([
            'google-timeline', // 18:00, untouched
            'garmin', //          18:29, the phone's minute is superseded
            'garmin', //          18:30
            'google-timeline', // 19:00, back to the phone
        ]);
    });

    it('never supersedes the watch', async () => {
        await importSegments([
            segment('garmin', '2026-07-12 18:29:31', 46.89, 6.92),
            segment('garmin', '2026-07-12 18:29:45', 46.89, 6.93),
        ]);

        expect(await active()).toHaveLength(2);
    });

    /**
     * The same outing, twice: the watch writes the file and Strava receives a
     * copy of it. Only the watch's own file kept the offset it was set to, so
     * that is the one the day is read off.
     */
    it('keeps the watch’s own file over Strava’s copy of it', async () => {
        await importSegments([
            segment('strava', '2026-07-12 18:29:31', 46.89, 6.92),
            segment('garmin', '2026-07-12 18:29:35', 46.89, 6.93),
        ]);

        expect(await active()).toEqual(['garmin']);
    });

    /** A track is a track: a Strava recording outranks the phone just the same. */
    it('drops a phone point for a minute Strava was recording', async () => {
        await importSegments([
            segment('google-timeline', '2026-07-12 18:29:00', 48.85, 2.35),
            segment('strava', '2026-07-12 18:29:31', 46.89, 6.92),
            segment('google-timeline', '2026-07-12 19:00:00', 48.87, 2.37),
        ]);

        expect(await active()).toEqual(['strava', 'google-timeline']);
    });

    /**
     * Two phones logging the same life: Arc keeps a point every thirty seconds
     * of a trip where Google keeps one every minute or two, so Arc has the
     * minutes both hold — and still gives way to a watch.
     */
    it('ranks Arc between the watch and Google Timeline', async () => {
        await importSegments([
            segment('google-timeline', '2026-07-12 18:00:10', 48.85, 2.35),
            segment('arc', '2026-07-12 18:00:40', 48.851, 2.351),
            segment('arc', '2026-07-12 18:29:10', 48.86, 2.36),
            segment('garmin', '2026-07-12 18:29:31', 46.89, 6.92),
            segment('google-timeline', '2026-07-12 19:00:00', 48.87, 2.37),
        ]);

        expect(await active()).toEqual(['arc', 'garmin', 'google-timeline']);
    });

    /** Three histories of one phone, and one minute of it each time. */
    it('ranks Dawarich between Arc and Google Timeline', async () => {
        await importSegments([
            segment('google-timeline', '2026-07-12 18:00:10', 48.85, 2.35),
            segment('dawarich', '2026-07-12 18:00:40', 48.851, 2.351),
            segment('dawarich', '2026-07-12 18:29:10', 48.86, 2.36),
            segment('arc', '2026-07-12 18:29:40', 48.861, 2.361),
            segment('google-timeline', '2026-07-12 19:00:00', 48.87, 2.37),
        ]);

        expect(await active()).toEqual(['dawarich', 'arc', 'google-timeline']);
    });

    it('changes nothing at all without a watch import', async () => {
        await importSegments(TIMELINE);

        expect(await active()).toHaveLength(2);
    });

    /**
     * Recomputed over the whole table, never incrementally: a Garmin export
     * arriving second has to supersede the Timeline already loaded.
     */
    it('supersedes a Timeline imported before the watch', async () => {
        await importSegments([segment('google-timeline', '2026-07-12 18:29:00', 48.85, 2.35)]);
        expect(await active()).toHaveLength(1);

        await importSegments([segment('garmin', '2026-07-12 18:29:31', 46.89, 6.92)]);

        expect(await active()).toEqual(['garmin']);
    });

    it('restores a minute the watch no longer covers', async () => {
        await importSegments([
            segment('google-timeline', '2026-07-12 18:29:00', 48.85, 2.35),
            segment('garmin', '2026-07-12 18:29:31', 46.89, 6.92),
        ]);
        expect(await active()).toHaveLength(1);

        await removeSource('garmin');

        expect(await active()).toEqual(['google-timeline']);
    });
});
