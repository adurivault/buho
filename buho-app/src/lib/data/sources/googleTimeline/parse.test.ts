import { describe, it, expect } from 'vitest';
import { readDrop } from '../registry';
import type { ImportEntry } from '../types';
import { parseTimelineData } from './parse';
import type { RawTimelineEntry } from './types';

describe('parseTimelineData', () => {
    it('parses a visit into one stationary segment', () => {
        const data: RawTimelineEntry[] = [
            {
                startTime: '2019-06-11T21:00:00.000+02:00',
                endTime: '2019-06-12T08:00:00.000+02:00',
                visit: {
                    topCandidate: {
                        placeLocation: 'geo:48.856600,2.352200',
                        placeID: 'place-abc',
                        semanticType: 'Home',
                    },
                },
            },
        ];

        const [seg] = parseTimelineData(data);
        expect(seg.segmentType).toBe('stationary');
        expect(seg.semanticType).toBe('Home');
        expect(seg.placeId).toBe('place-abc');
        expect(seg.activityType).toBeNull();
        expect(seg.distanceMeters).toBeNull();
        expect(seg.lat).toBeCloseTo(48.8566);
        expect(seg.lon).toBeCloseTo(2.3522);
        // 21:00 → 08:00 next day = 11h = 39600s
        expect(seg.durationSeconds).toBeCloseTo(39600, 0);
    });

    it('parses an activity into one moving segment (routed distance dropped)', () => {
        const data: RawTimelineEntry[] = [
            {
                startTime: '2019-06-12T08:00:00.000+02:00',
                endTime: '2019-06-12T08:28:15.000+02:00',
                activity: {
                    start: 'geo:48.856600,2.352200',
                    end: 'geo:48.873800,2.295000',
                    distanceMeters: '6871',
                    topCandidate: { type: 'in passenger vehicle' },
                },
            },
        ];

        const [seg] = parseTimelineData(data);
        expect(seg.segmentType).toBe('moving');
        expect(seg.activityType).toBe('in passenger vehicle');
        expect(seg.semanticType).toBeNull();
        expect(seg.placeId).toBeNull();
        // The routed activity distance (semantic layer) is not used: distance
        // comes from the raw path only, so a lone activity carries none.
        expect(seg.distanceMeters).toBeNull();
        expect(seg.lat).toBeCloseTo(48.8566);
        // Speed still uses the routed distance / duration (~6871 m over ~28m15s).
        expect(seg.speedKmh).toBeCloseTo(14.6, 0);
        // Heading start→end points roughly west (0..360).
        expect(seg.azimuthDegrees).toBeGreaterThanOrEqual(0);
        expect(seg.azimuthDegrees).toBeLessThan(360);
    });

    it('expands a timelinePath into one moving segment per point', () => {
        const data: RawTimelineEntry[] = [
            {
                startTime: '2019-06-12T06:00:00.000Z',
                endTime: '2019-06-12T08:00:00.000Z',
                timelinePath: [
                    { point: 'geo:48.858400,2.294500', durationMinutesOffsetFromStartTime: '17' },
                    { point: 'geo:48.860600,2.337600', durationMinutesOffsetFromStartTime: '18' },
                    { point: 'geo:48.853000,2.349900', durationMinutesOffsetFromStartTime: '25' },
                ],
            },
        ];

        const segs = parseTimelineData(data);
        expect(segs).toHaveLength(3);
        expect(segs.every((s) => s.segmentType === 'moving')).toBe(true);
        // Distance is the raw haversine leg to the next path point; the last
        // point has no successor, so its distance is null.
        expect(segs[0].distanceMeters).toBeGreaterThan(0);
        expect(segs[1].distanceMeters).toBeGreaterThan(0);
        expect(segs[2].distanceMeters).toBeNull();
        // Speed + azimuth derive from the leg to the next point. The last point
        // has no leg, so it's a standstill: speed 0, no heading.
        expect(segs[0].speedKmh).toBeGreaterThan(0);
        expect(segs[0].azimuthDegrees).toBeGreaterThanOrEqual(0);
        expect(segs[1].speedKmh).toBeGreaterThan(0);
        expect(segs[2].speedKmh).toBe(0);
        expect(segs[2].azimuthDegrees).toBeNull();
    });

    it('ignores timelineMemory and unrecognized entries', () => {
        const data: RawTimelineEntry[] = [
            {
                startTime: '2019-06-13T17:59:28.139+02:00',
                endTime: '2019-06-18T02:03:31.999+02:00',
                timelineMemory: { distanceFromOriginKms: '317' },
            },
            {
                startTime: '2019-06-13T18:00:00.000+02:00',
                endTime: '2019-06-13T18:00:00.000+02:00',
                somethingElse: true,
            },
        ];
        expect(parseTimelineData(data)).toHaveLength(0);
    });

    it('skips entries with malformed geo or timestamps', () => {
        const data = [
            {
                startTime: 'not-a-date',
                endTime: 'x',
                visit: { topCandidate: { placeLocation: 'geo:1,2' } },
            },
            {
                startTime: '2019-06-12T06:00:00.000Z',
                endTime: '2019-06-12T06:00:00.000Z',
                visit: { topCandidate: { placeLocation: 'not-geo' } },
            },
        ] as RawTimelineEntry[];
        expect(parseTimelineData(data)).toHaveLength(0);
    });

    describe('timezone handling', () => {
        // These assertions hold regardless of the test runner's local timezone:
        // wall-clock is derived from the event offset, never from the browser.
        it('stores the wall-clock from the event offset, not the runner timezone', () => {
            const data: RawTimelineEntry[] = [
                {
                    startTime: '2020-01-01T20:30:00.000+07:00', // Bangkok evening
                    endTime: '2020-01-01T21:00:00.000+07:00',
                    visit: {
                        topCandidate: {
                            placeLocation: 'geo:13.7563,100.5018',
                            semanticType: 'Unknown',
                        },
                    },
                },
            ];
            const [seg] = parseTimelineData(data);
            expect(seg.timestamp).toBe('2020-01-01 20:30:00');
            expect(seg.date).toBe('2020-01-01');
        });

        it('propagates the neighbouring offset to UTC-only timelinePath points', () => {
            // A visit at +02:00 establishes the local offset; the following
            // timelinePath is in UTC and must inherit +02:00 — so 06:17Z → 08:17.
            const data: RawTimelineEntry[] = [
                {
                    startTime: '2019-06-12T05:00:00.000+02:00',
                    endTime: '2019-06-12T05:30:00.000+02:00',
                    visit: {
                        topCandidate: { placeLocation: 'geo:48.86,2.35', semanticType: 'Home' },
                    },
                },
                {
                    startTime: '2019-06-12T06:00:00.000Z',
                    endTime: '2019-06-12T07:00:00.000Z',
                    timelinePath: [
                        {
                            point: 'geo:48.858400,2.294500',
                            durationMinutesOffsetFromStartTime: '17',
                        },
                    ],
                },
            ];
            const segs = parseTimelineData(data);
            const pathSeg = segs.find((s) => s.segmentType === 'moving')!;
            // 06:00Z + 17min = 06:17Z, +02:00 carried = 08:17 local
            expect(pathSeg.timestamp).toBe('2019-06-12 08:17:00');
        });
    });

    describe('an Android phone’s file', () => {
        // The same morning as an iPhone would write it, in Android's spelling:
        // the phone is in Paris, and its times are written from another zone.
        const visit = {
            startTime: '2024-06-15T07:00:00.000+00:00',
            endTime: '2024-06-15T08:00:00.000+00:00',
            startTimeTimezoneUtcOffsetMinutes: 120,
            endTimeTimezoneUtcOffsetMinutes: 120,
            visit: {
                hierarchyLevel: 0,
                topCandidate: {
                    placeId: 'place-home',
                    semanticType: 'INFERRED_HOME',
                    placeLocation: { latLng: '48.8566°, 2.3522°' },
                },
            },
        };
        const activity = {
            startTime: '2024-06-15T08:00:00.000+00:00',
            endTime: '2024-06-15T08:30:00.000+00:00',
            startTimeTimezoneUtcOffsetMinutes: 120,
            endTimeTimezoneUtcOffsetMinutes: 120,
            activity: {
                start: { latLng: '48.8566°, 2.3522°' },
                end: { latLng: '48.8738°, 2.295°' },
                distanceMeters: 6000.5,
                topCandidate: { type: 'IN_PASSENGER_VEHICLE' },
            },
        };
        const path = {
            startTime: '2024-06-15T08:00:00.000+00:00',
            endTime: '2024-06-15T10:00:00.000+00:00',
            timelinePath: [
                { point: '48.8566°, 2.3522°', time: '2024-06-15T08:05:00.000+00:00' },
                { point: '48.8738°, 2.295°', time: '2024-06-15T08:20:00.000+00:00' },
            ],
        };

        it('reads a visit, its place and its label in the iPhone’s words', () => {
            const [seg] = parseTimelineData([visit]);
            expect(seg).toMatchObject({
                segmentType: 'stationary',
                lat: 48.8566,
                lon: 2.3522,
                placeId: 'place-home',
                semanticType: 'Inferred Home',
            });
        });

        it('reads an activity, its heading and its speed', () => {
            const [seg] = parseTimelineData([activity]);
            expect(seg.activityType).toBe('in passenger vehicle');
            expect(seg.speedKmh).toBeCloseTo(12, 0);
            expect(seg.azimuthDegrees).toBeGreaterThan(270);
        });

        it('takes each point of a path at its own time', () => {
            const segs = parseTimelineData([path]);
            expect(segs.map((seg) => seg.timestamp)).toEqual([
                '2024-06-15 08:05:00',
                '2024-06-15 08:20:00',
            ]);
            expect(segs[0].durationSeconds).toBe(15 * 60);
            expect(segs[0].distanceMeters).toBeGreaterThan(4000);
        });

        it('reads every time in the offset stated beside it, a path in its neighbour’s', () => {
            const segs = parseTimelineData([visit, path]);
            expect(segs.map((seg) => seg.timestamp)).toEqual([
                '2024-06-15 09:00:00',
                '2024-06-15 10:05:00',
                '2024-06-15 10:20:00',
            ]);
        });

        it('is claimed and read from the file itself', async () => {
            const content = JSON.stringify({ semanticSegments: [visit, path], rawSignals: [] });
            const entry: ImportEntry = {
                path: 'Timeline.json',
                name: 'Timeline.json',
                peek: async (length) => content.slice(0, length),
                text: async () => content,
                bytes: async () => new TextEncoder().encode(content),
            };
            expect((await readDrop([entry])).positions).toHaveLength(3);
        });
    });

    it('throws for null / undefined / non-array input', () => {
        expect(() => parseTimelineData(null as never)).toThrow('cannot be null or undefined');
        expect(() => parseTimelineData(undefined as never)).toThrow('cannot be null or undefined');
        expect(() => parseTimelineData('nope' as never)).toThrow('must be an array');
    });

    it('handles empty input', () => {
        expect(parseTimelineData([])).toHaveLength(0);
    });
});
