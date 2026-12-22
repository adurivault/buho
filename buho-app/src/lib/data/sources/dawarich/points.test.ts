import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackFix } from '#lib/data/geo/trackSegments.ts';
import { fixSegments, readPoint } from './points';
import type { RawDawarichPoint } from './types';

// Local time leans on the importing machine's zone, so the machine is held to
// one: an hour east of UTC, as the invented points are in winter.
beforeEach(() => {
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-60);
});
afterEach(() => {
    vi.restoreAllMocks();
});

const START = Date.UTC(2025, 2, 14, 8);
const MINUTE = 60;
const HOUR = 3600;

/** A point as either export writes it: positions as text, the time in seconds. */
const point = (extra: Partial<RawDawarichPoint> = {}): RawDawarichPoint => ({
    latitude: '47.0',
    longitude: '3.0',
    timestamp: START / 1000,
    accuracy: 10,
    vertical_accuracy: 4,
    altitude: 200,
    velocity: '1.5',
    topic: null,
    anomaly: null,
    ...extra,
});

describe('readPoint', () => {
    it('reads a position, its instant and its speed', () => {
        expect(readPoint(point())).toMatchObject({
            ms: START,
            lat: 47,
            lon: 3,
            speed: 1.5,
            altitude: 200,
            offsetMinutes: 60,
        });
    });

    it('leaves out a point imported from Google, whose original is read instead', () => {
        expect(readPoint(point({ topic: 'Google Maps Phone Timeline Export' }))).toBeNull();
        expect(readPoint(point({ topic: 'Google Maps Timeline Export' }))).toBeNull();
        // OwnTracks fills the same column with the address it publishes to.
        expect(readPoint(point({ topic: 'owntracks/someone/phone' }))).not.toBeNull();
    });

    it('leaves out what Dawarich marked impossible, and what is too vague to draw', () => {
        expect(readPoint(point({ anomaly: true }))).toBeNull();
        expect(readPoint(point({ accuracy: 2400 }))).toBeNull();
        expect(readPoint(point({ accuracy: null }))).not.toBeNull();
    });

    it('leaves out a point with no position or no time', () => {
        expect(readPoint(point({ latitude: null }))).toBeNull();
        expect(readPoint(point({ latitude: '0.0', longitude: '0.0' }))).toBeNull();
        expect(readPoint(point({ latitude: '147' }))).toBeNull();
        expect(readPoint(point({ timestamp: null }))).toBeNull();
        expect(readPoint(null)).toBeNull();
        expect(readPoint('a line that is not a point')).toBeNull();
    });

    it('reads no speed or altitude where the tracker measured none', () => {
        expect(readPoint(point({ velocity: '0' }))?.speed).toBeNull();
        expect(readPoint(point({ velocity: '-1' }))?.speed).toBeNull();
        expect(readPoint(point({ velocity: '' }))?.speed).toBeNull();
        expect(readPoint(point({ vertical_accuracy: -1 }))?.altitude).toBeNull();
    });
});

/** A fix `seconds` after the start, `meters` north of it. */
const fix = (seconds: number, meters: number): TrackFix =>
    readPoint(
        point({
            timestamp: START / 1000 + seconds,
            latitude: String(47 + meters / 111_195),
            velocity: null,
        })
    )!;

const shape = (fixes: TrackFix[]) =>
    fixSegments(fixes).map((s) => [s.segmentType, s.timestamp.slice(11), s.durationSeconds]);

describe('fixSegments', () => {
    it('makes a trip of fixes that follow each other', () => {
        const segments = fixSegments([fix(0, 0), fix(60, 300), fix(120, 600)]);
        expect(segments.every((s) => s.source === 'dawarich')).toBe(true);
        expect(segments.every((s) => s.segmentType === 'moving')).toBe(true);
        expect(segments[0]).toMatchObject({
            timestamp: '2025-03-14 09:00:00',
            date: '2025-03-14',
            durationSeconds: 60,
            activityType: null,
        });
        expect(segments[0].distanceMeters).toBeCloseTo(300, 0);
        expect(segments[0].speedKmh).toBeCloseTo(18, 0);
    });

    it('reads a silence that ends close by as a stay', () => {
        const segments = fixSegments([fix(0, 0), fix(60, 300), fix(8 * HOUR, 900)]);
        const stays = segments.filter((s) => s.segmentType === 'stationary');
        expect(stays).toHaveLength(1);
        expect(stays[0]).toMatchObject({
            timestamp: '2025-03-14 09:01:00',
            endTimestamp: '2025-03-14 17:00:00',
            durationSeconds: 8 * HOUR - 60,
        });
        // Where the trip before it ended, not where the next one was picked up.
        expect(stays[0].lat).toBeCloseTo(47 + 300 / 111_195, 6);
    });

    it('reads a silence that ends far off as one leg, up to three hours', () => {
        const train = fixSegments([fix(0, 0), fix(2 * HOUR, 200_000)]);
        expect(train.some((s) => s.segmentType === 'stationary')).toBe(false);
        expect(train[0].durationSeconds).toBe(2 * HOUR);
        expect(train[0].distanceMeters).toBeCloseTo(200_000, -3);
    });

    it('says nothing of a longer one', () => {
        const segments = fixSegments([fix(0, 0), fix(60, 300), fix(9 * HOUR, 200_000)]);
        const claimed = segments.reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0);
        expect(claimed).toBe(60);
        expect(segments.every((s) => (s.distanceMeters ?? 0) < 1_000)).toBe(true);
    });

    it('says nothing of a silence of several days either, even back at the same place', () => {
        const segments = fixSegments([fix(0, 0), fix(60, 300), fix(20 * 24 * HOUR, 400)]);
        expect(segments.some((s) => s.segmentType === 'stationary')).toBe(false);
        expect(segments.reduce((sum, s) => sum + (s.durationSeconds ?? 0), 0)).toBe(60);
    });

    it('keeps short silences inside the trip', () => {
        expect(shape([fix(0, 0), fix(4 * MINUTE, 50), fix(5 * MINUTE, 300)])[0]).toEqual([
            'moving',
            '09:00:00',
            4 * MINUTE,
        ]);
    });

    it('takes the points in any order, and each instant once', () => {
        const fixes = [fix(0, 0), fix(60, 300), fix(8 * HOUR, 900), fix(8 * HOUR + 60, 1_200)];
        expect(fixSegments([...fixes].reverse().concat(fixes))).toEqual(fixSegments(fixes));
    });
});
