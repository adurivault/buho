import { describe, expect, it } from 'vitest';
import { generateTimeline } from './places';
import { buildAgenda, meters, type LatLon } from './agenda';
import { parseTimelineData } from '#lib/data/sources/googleTimeline/parse.ts';
import { haversineMeters } from '#lib/data/geo/haversine.ts';

/**
 * The location sample, read by the Timeline parser like a real export, and
 * held to the life it was drawn from.
 */

const UNTIL = new Date('2026-06-30');
const agenda = buildAgenda({ until: UNTIL });
const entries = generateTimeline({ until: UNTIL, agenda });
const segments = parseTimelineData(entries);
const days = new Map(agenda.days.map((day) => [day.date, day]));

const stays = segments.filter((s) => s.segmentType === 'stationary');
const moving = segments.filter((s) => s.segmentType === 'moving');
const PARIS = { lat: 48.8566, lon: 2.3522 };
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
    haversineMeters(a, b) / 1000;

describe('the location sample goes through the Timeline parser', () => {
    it('yields stays and moves, nearly every day of four years', () => {
        expect(stays.length).toBeGreaterThan(5_000);
        expect(moving.length).toBeGreaterThan(30_000);
        expect(new Set(segments.map((s) => s.date)).size).toBeGreaterThan(1_400);
    });

    it('never has two stays at once', () => {
        const ordered = entries
            .filter((e) => 'visit' in e)
            .map((e) => e as { startTime: string; endTime: string })
            .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
        for (let i = 1; i < ordered.length; i += 1) {
            expect(Date.parse(ordered[i].startTime)).toBeGreaterThanOrEqual(
                Date.parse(ordered[i - 1].endTime)
            );
        }
    });

    /** A night at home is one visit across midnight, not two cut at it. */
    it('does not cut the night at midnight', () => {
        const atMidnight = stays.filter((s) => s.timestamp.slice(11, 16) === '00:00');
        expect(atMidnight.length).toBeLessThan(days.size * 0.05);
    });
});

describe('the journeys are drawn along the way', () => {
    /** Consecutive points of a journey are close: a path, not a jump. */
    it('samples a journey in town densely', () => {
        const gaps: number[] = [];
        for (let i = 1; i < moving.length; i += 1) {
            const a = moving[i - 1];
            const b = moving[i];
            if (km(a, PARIS) < 8 && km(b, PARIS) < 8 && a.endTimestamp === b.timestamp) {
                gaps.push(km(a, b) * 1000);
            }
        }
        gaps.sort((x, y) => x - y);
        expect(gaps.length).toBeGreaterThan(10_000);
        expect(gaps[Math.floor(gaps.length / 2)]).toBeLessThan(150);
    });

    /** Trains and motorways bend; only a plane flies straight. */
    it('never jumps across the country in one stride', () => {
        let longest = 0;
        for (let i = 1; i < moving.length; i += 1) {
            const a = moving[i - 1];
            const b = moving[i];
            if (a.endTimestamp === b.timestamp) longest = Math.max(longest, km(a, b));
        }
        expect(longest).toBeLessThan(60);
    });

    /** Every journey sets off from where the last one ended, in every city. */
    it('leaves from where it is, and arrives where it stays', () => {
        let here: LatLon | null = null;
        const jumps: string[] = [];
        for (const episode of agenda.episodes) {
            const [start, end]: LatLon[] =
                episode.type === 'stay'
                    ? [
                          [episode.place.lat, episode.place.lon],
                          [episode.place.lat, episode.place.lon],
                      ]
                    : [episode.path[0], episode.path[episode.path.length - 1]];
            // A beach or a terminal can be a good walk from the nearest street.
            if (here && meters(here, start) > 900) {
                jumps.push(`${here} > ${start} (${episode.type})`);
            }
            here = end;
        }
        expect(jumps).toEqual([]);
    });
});

describe('seen from far away', () => {
    it('reaches other continents, and most of the countries around', () => {
        const farthest = Math.max(...stays.map((s) => km(s, PARIS)));
        expect(farthest).toBeGreaterThan(9_000);
        // Squares of two degrees slept, eaten or walked in.
        const squares = new Set(
            stays.map((s) => `${Math.floor(s.lat / 2)}/${Math.floor(s.lon / 2)}`)
        );
        expect(squares.size).toBeGreaterThan(25);
    });

    /** The clock goes forward on the way to Tokyo, and the flight is no faster for it. */
    it('flies at the speed of a plane, whatever the time it lands', () => {
        const flights = moving.filter((s) => s.activityType === 'flying');
        expect(flights.length).toBeGreaterThan(20);
        for (const { speedKmh } of flights) {
            expect(speedKmh).toBeGreaterThan(300);
            expect(speedKmh).toBeLessThan(900);
        }
    });

    it('sleeps at night on the other side of the world', () => {
        // The first night away is spent in the air.
        const nights = agenda.days.filter(
            ({ trip }, i) => trip?.city === 'tokyo' && agenda.days[i - 2]?.trip === trip
        );
        expect(nights.length).toBeGreaterThan(2);
        for (const { date } of nights) {
            const small = `${date} 04:00:00`;
            const bed = stays.find((s) => s.timestamp <= small && s.endTimestamp > small);
            expect(bed?.placeId).toBe('demo-tokyo-0');
        }
    });
});

describe('the places follow the life', () => {
    it('spends office days at the office', () => {
        const work = stays.filter((s) => days.get(s.date)?.kind === 'work');
        const atWork = work.filter((s) => s.semanticType === 'Work');
        expect(atWork.length).toBeGreaterThan(days.size * 0.2);
    });

    it('sleeps at home on an ordinary night', () => {
        const ordinary = [...days.values()].filter(
            (d) => !d.trip && !d.late && !d.untracked && d.kind !== 'sick'
        );
        let home = 0;
        let counted = 0;
        for (const day of ordinary) {
            const night = `${day.date} 04:00:00`;
            const stay = stays.find((s) => s.timestamp <= night && s.endTimestamp >= night);
            if (!stay) continue;
            counted += 1;
            if (stay.semanticType === 'Home') home += 1;
        }
        expect(counted).toBeGreaterThan(ordinary.length * 0.8);
        expect(home / counted).toBeGreaterThan(0.95);
    });

    it('moves house halfway through', () => {
        const homes = new Set(stays.filter((s) => s.semanticType === 'Home').map((s) => s.placeId));
        expect(homes.size).toBe(2);
    });

    it('goes where the holidays go', () => {
        const away = stays.filter((s) => {
            const day = days.get(s.date);
            return day?.trip && day.date !== day.trip.from && day.date !== day.trip.to;
        });
        const there = away.filter((s) => km(s, days.get(s.date)!.trip!) < 15);
        expect(there.length / away.length).toBeGreaterThan(0.85);
    });
});
