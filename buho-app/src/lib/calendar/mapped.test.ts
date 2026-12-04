import { describe, expect, test } from 'vitest';
import type { DayTrack } from '#lib/visualizations/dayRaceData.ts';
import {
    assignSlots,
    buildMapped,
    spreadPiles,
    SPREAD_METERS,
    tallyInView,
    type MappedDataset,
    type MappedPlayRows,
} from './mapped';

/** A day home at (0, 0) until 08:00, at (1, 2) by 09:00 and there for the rest (clock minutes 240 → 300). */
function track(day: string): DayTrack {
    return {
        day,
        times: Float32Array.from([0, 240, 300, 1440]),
        lons: Float32Array.from([0, 0, 1, 1]),
        lats: Float32Array.from([0, 0, 2, 2]),
        gapAfter: new Uint8Array(4),
        garmin: new Uint8Array(4),
    };
}

/** Epoch ms of a naive wall-clock time. */
const at = (iso: string) => Date.parse(`${iso}Z`);

function rows(plays: [string, string | null, string?][]): MappedPlayRows {
    return {
        numRows: plays.length,
        ms: plays.map(([iso]) => at(iso)),
        artist: plays.map(([, artist]) => artist),
        track: plays.map(([, , name]) => name ?? null),
    };
}

const METERS_PER_DEGREE = 111_320;

describe('buildMapped', () => {
    test('puts each play where its day was when it started', () => {
        const mapped = buildMapped(
            [track('2024-03-01')],
            rows([['2024-03-01T08:30:00', 'The Paper Lanterns', 'Glow']])
        );
        expect(mapped.count).toBe(1);
        expect(mapped.lon[0]).toBeCloseTo(0.5);
        expect(mapped.lat[0]).toBeCloseTo(1);
        expect(mapped.row[0]).toBe(0);
        expect(mapped.artists[mapped.artist[0]]).toBe('The Paper Lanterns');
    });

    test('leaves out plays on days with no track, and plays with no artist', () => {
        const mapped = buildMapped(
            [track('2024-03-01')],
            rows([
                ['2024-02-28T12:00:00', 'The Paper Lanterns'],
                ['2024-03-01T12:00:00', null],
                // 02:00 on the 2nd still belongs to the 1st's night.
                ['2024-03-02T02:00:00', 'Velvet Orchard'],
                ['2024-03-02T12:00:00', 'Velvet Orchard'],
            ])
        );
        expect(mapped.count).toBe(1);
        expect(mapped.row[0]).toBe(2);
        expect(mapped.artists).toEqual(['Velvet Orchard']);
    });

    test('frames the spots the plays fall on', () => {
        const mapped = buildMapped(
            [track('2024-03-01')],
            rows([
                ['2024-03-01T05:00:00', 'Velvet Orchard'],
                ['2024-03-01T12:00:00', 'Velvet Orchard'],
            ])
        );
        const [[west, south], [east, north]] = mapped.bounds!;
        expect(west).toBeLessThan(0);
        expect(south).toBeLessThan(0);
        expect(east).toBeGreaterThan(1);
        expect(north).toBeGreaterThan(2);
    });

    test('has nothing to frame when nothing is placed', () => {
        const mapped = buildMapped([], rows([['2024-03-01T05:00:00', 'Velvet Orchard']]));
        expect(mapped.count).toBe(0);
        expect(mapped.bounds).toBeNull();
        expect(mapped.artists).toEqual([]);
    });
});

describe('spreadPiles', () => {
    test('leaves the first play on its spot and spreads the next ones round it', () => {
        const lon = Float64Array.from([2, 2, 2, 2, 5]);
        const lat = Float64Array.from([0, 0, 0, 0, 1]);
        spreadPiles(lon, lat);

        expect(lon[0]).toBe(2);
        expect(lat[0]).toBe(0);
        // A play alone on its spot does not move.
        expect(lon[4]).toBe(5);
        expect(lat[4]).toBe(1);
        // The k-th neighbour sits spacing·√k metres out (at the equator a degree
        // spans the same distance both ways).
        for (const k of [1, 2, 3]) {
            const meters = Math.hypot(lon[k] - 2, lat[k]) * METERS_PER_DEGREE;
            expect(meters).toBeCloseTo(SPREAD_METERS * Math.sqrt(k), 6);
        }
        // Each in its own direction.
        const angles = [1, 2, 3].map((k) => Math.atan2(lat[k], lon[k] - 2));
        expect(new Set(angles.map((a) => a.toFixed(3))).size).toBe(3);
    });

    test('counts plays a few metres apart as one spot', () => {
        const lon = Float64Array.from([2, 2 + 2e-5]);
        const lat = Float64Array.from([0, 0]);
        spreadPiles(lon, lat);
        const meters = Math.hypot(lon[1] - 2, lat[1]) * METERS_PER_DEGREE;
        expect(meters).toBeCloseTo(SPREAD_METERS, 6);
    });

    test('keeps the spread round on the ground away from the equator', () => {
        const lon = Float64Array.from([10, 10]);
        const lat = Float64Array.from([60, 60]);
        spreadPiles(lon, lat);
        const east = (lon[1] - 10) * METERS_PER_DEGREE * Math.cos((60 * Math.PI) / 180);
        const north = (lat[1] - 60) * METERS_PER_DEGREE;
        expect(Math.hypot(east, north)).toBeCloseTo(SPREAD_METERS, 6);
    });
});

/** A dataset laid out by hand: one play per point, unspread. */
function dataset(points: [number, number, string][]): MappedDataset {
    const artists: string[] = [];
    const artist = points.map(([, , name]) => {
        if (!artists.includes(name)) artists.push(name);
        return artists.indexOf(name);
    });
    return {
        count: points.length,
        lon: Float64Array.from(points, ([lon]) => lon),
        lat: Float64Array.from(points, ([, lat]) => lat),
        artist: Uint32Array.from(artist),
        row: Uint32Array.from(points, (_, i) => i),
        artists,
        bounds: null,
    };
}

describe('tallyInView', () => {
    const mapped = dataset([
        [2.35, 48.85, 'Velvet Orchard'],
        [2.36, 48.86, 'Velvet Orchard'],
        [2.34, 48.84, 'Cobalt Sundays'],
        [2.33, 48.87, 'Amber Static'],
        // Far from Paris.
        [-73.98, 40.75, 'Amber Static'],
        [-73.99, 40.74, 'Amber Static'],
        [-73.97, 40.76, 'Amber Static'],
    ]);
    const paris = { west: 2.2, south: 48.8, east: 2.5, north: 48.9 };

    test('ranks the artists by their plays in view, not by all their plays', () => {
        const tally = tallyInView(mapped, paris, 2);
        expect(tally.plays).toBe(4);
        expect(tally.artists).toBe(3);
        expect(tally.top).toEqual([
            { artist: 0, plays: 2 },
            // Tied with Cobalt Sundays: by name.
            { artist: 2, plays: 1 },
        ]);
        expect(tally.others).toEqual({ artists: 1, plays: 1 });
    });

    test('counts every play when there is no view yet', () => {
        const tally = tallyInView(mapped, null, 1);
        expect(tally.plays).toBe(7);
        expect(tally.top).toEqual([{ artist: 2, plays: 4 }]);
        expect(tally.others).toEqual({ artists: 2, plays: 3 });
    });

    test('finds the plays in a copy of the world west of -180', () => {
        const wrapped = { west: 2.2 - 360, south: 48.8, east: 2.5 - 360, north: 48.9 };
        expect(tallyInView(mapped, wrapped, 3).plays).toBe(4);
    });

    test('counts everything once the view spans the whole world', () => {
        const world = { west: -300, south: -85, east: 300, north: 85 };
        expect(tallyInView(mapped, world, 3).plays).toBe(7);
    });

    test('has nothing to rank in an empty part of the map', () => {
        const sea = { west: -30, south: 30, east: -20, north: 40 };
        expect(tallyInView(mapped, sea, 3)).toEqual({
            plays: 0,
            artists: 0,
            top: [],
            others: { artists: 0, plays: 0 },
        });
    });
});

describe('assignSlots', () => {
    test('hands out the slots in rank order the first time', () => {
        expect(assignSlots(['A', 'B', 'C'], new Map(), 3)).toEqual(
            new Map([
                ['A', 0],
                ['B', 1],
                ['C', 2],
            ])
        );
    });

    test('lets an artist keep its slot while it stays on top, and gives a newcomer a free one', () => {
        const before = new Map([
            ['A', 0],
            ['B', 1],
            ['C', 2],
        ]);
        expect(assignSlots(['C', 'D', 'A'], before, 3)).toEqual(
            new Map([
                ['C', 2],
                ['A', 0],
                ['D', 1],
            ])
        );
    });

    test('never hands out more slots than there are', () => {
        expect(assignSlots(['A', 'B', 'C'], new Map([['C', 5]]), 2)).toEqual(
            new Map([
                ['A', 0],
                ['B', 1],
            ])
        );
    });
});
