import { describe, expect, it } from 'vitest';
import type { RawArcItem, RawArcSample } from './types';
import { MAX_ACCURACY_METERS, THIN_SECONDS } from '#lib/data/geo/phoneFixes.ts';
import { activityName, itemSegments } from './segments';

/** A sample `seconds` after 08:00 UTC on an invented day, on a line heading east. */
function sample(seconds: number, extra: Partial<RawArcSample> = {}, accuracy = 8): RawArcSample {
    const date = new Date(Date.UTC(2025, 2, 14, 8, 0, seconds)).toISOString();
    return {
        date,
        secondsFromGMT: 3600,
        location: {
            latitude: 48.85,
            // ~3 m a second: a brisk walk.
            longitude: 2.35 + seconds * 0.00004,
            horizontalAccuracy: accuracy,
            verticalAccuracy: 4,
            altitude: 40,
            speed: 3,
            timestamp: date,
        },
        ...extra,
    };
}

const iso = (seconds: number) => new Date(Date.UTC(2025, 2, 14, 8, 0, seconds)).toISOString();

function trip(samples: RawArcSample[], activityType = 'walking'): RawArcItem {
    return {
        itemId: 'trip',
        isVisit: false,
        activityType,
        startDate: samples[0].date,
        endDate: samples[samples.length - 1].date,
        samples,
    };
}

const visit = (extra: Partial<RawArcItem> = {}): RawArcItem => ({
    itemId: 'visit',
    isVisit: true,
    startDate: iso(0),
    endDate: iso(3600),
    center: { latitude: 48.8566, longitude: 2.3522 },
    samples: [sample(0)],
    ...extra,
});

const cursor = () => ({ offsetMinutes: 0 });

describe('itemSegments: visits', () => {
    it('becomes one stationary segment at Arc’s centre, in local time', () => {
        const [segment, ...rest] = itemSegments(visit(), cursor());
        expect(rest).toEqual([]);
        expect(segment).toMatchObject({
            source: 'arc',
            segmentType: 'stationary',
            // 08:00 UTC, one hour east of it.
            timestamp: '2025-03-14 09:00:00',
            endTimestamp: '2025-03-14 10:00:00',
            date: '2025-03-14',
            durationSeconds: 3600,
            lat: 48.8566,
            lon: 2.3522,
            activityType: null,
            distanceMeters: null,
        });
    });

    it('keeps the place it was assigned to, when Arc names one', () => {
        const [segment] = itemSegments(visit({ place: { placeId: 'place-1' } }), cursor());
        expect(segment.placeId).toBe('place-1');
    });

    it('falls back on its fixes when Arc settled no centre', () => {
        const [segment] = itemSegments(
            visit({ center: undefined, samples: [sample(0), sample(10)] }),
            cursor()
        );
        expect(segment.lat).toBeCloseTo(48.85);
        expect(segment.lon).toBeCloseTo(2.3502);
    });

    /** Arc leaves thousands of these behind: a few samples on one second, linked to nothing. */
    it('drops a fragment with no duration', () => {
        expect(itemSegments(visit({ endDate: iso(0) }), cursor())).toEqual([]);
    });

    it('drops a deleted item', () => {
        expect(itemSegments(visit({ deleted: true }), cursor())).toEqual([]);
    });

    it('carries the offset over from the item before when it has no sample', () => {
        const shared = { offsetMinutes: 0 };
        itemSegments(visit({ samples: [sample(0, { secondsFromGMT: 7200 })] }), shared);
        const [segment] = itemSegments(visit({ samples: [] }), shared);
        expect(segment.timestamp).toBe('2025-03-14 10:00:00');
    });
});

describe('itemSegments: trips', () => {
    it('becomes a track, a point per leg, in the column’s vocabulary', () => {
        const segments = itemSegments(trip([sample(0), sample(30), sample(60)], 'car'), cursor());
        expect(segments.map((s) => s.timestamp)).toEqual([
            '2025-03-14 09:00:00',
            '2025-03-14 09:00:30',
            '2025-03-14 09:01:00',
        ]);
        expect(segments.every((s) => s.segmentType === 'moving')).toBe(true);
        expect(segments[0].activityType).toBe('in passenger vehicle');
        expect(segments[0].distanceMeters).toBeGreaterThan(80);
        expect(segments[0].speedKmh).toBeCloseTo(3 * 3.6);
        // The last fix ends the trip: no leg left to measure.
        expect(segments[2]).toMatchObject({
            durationSeconds: 0,
            speedKmh: 0,
            distanceMeters: null,
        });
    });

    it('keeps a fix every thirty seconds, and both ends', () => {
        const samples = Array.from({ length: 121 }, (_, i) => sample(i));
        const segments = itemSegments(trip(samples), cursor());
        expect(segments).toHaveLength(120 / THIN_SECONDS + 1);
        expect(segments[0].timestamp).toBe('2025-03-14 09:00:00');
        expect(segments.at(-1)?.timestamp).toBe('2025-03-14 09:02:00');
    });

    it('keeps more of a fast trip, so its bends survive', () => {
        // 100 m a second: a train.
        const samples = Array.from({ length: 31 }, (_, i) =>
            sample(i, {
                location: { latitude: 48.85, longitude: 2.35 + i * 0.00137, horizontalAccuracy: 8 },
            })
        );
        expect(itemSegments(trip(samples, 'train'), cursor()).length).toBeGreaterThan(10);
    });

    it('leaves out fixes too vague to draw, and samples with no fix', () => {
        const segments = itemSegments(
            trip([
                sample(0),
                sample(10, {}, MAX_ACCURACY_METERS + 1),
                sample(20, { location: null }),
                sample(40),
            ]),
            cursor()
        );
        expect(segments.map((s) => s.timestamp)).toEqual([
            '2025-03-14 09:00:00',
            '2025-03-14 09:00:40',
        ]);
    });

    it('drops what Arc itself marked as noise', () => {
        expect(itemSegments(trip([sample(0), sample(60)], 'bogus'), cursor())).toEqual([]);
    });

    /** A flight lands in another offset, and each end of it reads its own. */
    it('reads each fix in its own offset', () => {
        const segments = itemSegments(
            trip([sample(0), sample(60, { secondsFromGMT: -18000 })], 'airplane'),
            cursor()
        );
        expect(segments.map((s) => s.timestamp)).toEqual([
            '2025-03-14 09:00:00',
            '2025-03-14 03:01:00',
        ]);
        expect(segments[0].activityType).toBe('flying');
    });
});

describe('activityName', () => {
    it('speaks the shared vocabulary where Arc has a word of its own', () => {
        expect(activityName('car')).toBe('in passenger vehicle');
        expect(activityName('metro')).toBe('in subway');
        expect(activityName('airplane')).toBe('flying');
    });

    it('keeps the words both already share, and spells out the rest', () => {
        expect(activityName('cycling')).toBe('cycling');
        expect(activityName('inlineSkating')).toBe('inline skating');
        expect(activityName(undefined)).toBeNull();
    });
});
