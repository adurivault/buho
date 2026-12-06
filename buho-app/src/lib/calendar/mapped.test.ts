import { describe, expect, test } from 'vitest';
import type { DayTrack } from '#lib/visualizations/dayRaceData.ts';
import { degreesPerPixel, REPLAY_KIND } from './replay';
import {
    assignSlots,
    combineMapped,
    mappedBounds,
    MAPPED_LAYERS,
    placeAll,
    placeLayer,
    layoutMarks,
    MAPPED_MAX_ZOOM,
    PILE_NEIGHBOUR,
    tallyInView,
    type MappedDataset,
    type MappedRows,
    type PlacedLayer,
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

function rows(marks: [string, string | null][], kind: number = REPLAY_KIND.play): MappedRows {
    return {
        numRows: marks.length,
        ms: marks.map(([iso]) => at(iso)),
        group: marks.map(([, group]) => group),
        kind: marks.map(() => kind),
    };
}

describe('placeLayer', () => {
    test('puts each mark where its day was when it happened', () => {
        const placed = placeLayer(
            [track('2024-03-01')],
            rows([['2024-03-01T08:30:00', 'The Paper Lanterns']])
        );
        expect(placed.count).toBe(1);
        expect(placed.lon[0]).toBeCloseTo(0.5);
        expect(placed.lat[0]).toBeCloseTo(1);
        expect(placed.row[0]).toBe(0);
        expect(placed.kind[0]).toBe(REPLAY_KIND.play);
        expect(placed.ms[0]).toBe(at('2024-03-01T08:30:00'));
        expect(placed.groups[placed.group[0]]).toBe('The Paper Lanterns');
    });

    test('leaves out marks on days with no track, and marks with no group', () => {
        const placed = placeLayer(
            [track('2024-03-01')],
            rows([
                ['2024-02-28T12:00:00', 'The Paper Lanterns'],
                ['2024-03-01T12:00:00', null],
                // 02:00 on the 2nd still belongs to the 1st's night.
                ['2024-03-02T02:00:00', 'Velvet Orchard'],
                ['2024-03-02T12:00:00', 'Velvet Orchard'],
            ])
        );
        expect(placed.count).toBe(1);
        expect(placed.row[0]).toBe(2);
        expect(placed.groups).toEqual(['Velvet Orchard']);
    });

    test('places every loaded module, and only those', () => {
        const placed = placeAll([track('2024-03-01')], {
            listening: {
                ...rows([['2024-03-01T05:00:00', 'Velvet Orchard']]),
                track: ['Low Tide'],
            },
        });
        expect(Object.keys(placed)).toEqual(['listening']);
        expect(placed.listening!.count).toBe(1);
    });
});

describe('mappedBounds', () => {
    test('frames the spots every module falls on', () => {
        const day = [track('2024-03-01')];
        const bounds = mappedBounds({
            listening: placeLayer(day, rows([['2024-03-01T05:00:00', 'Velvet Orchard']])),
            messages: placeLayer(day, rows([['2024-03-01T12:00:00', 'Sam']], REPLAY_KIND.sent)),
        });
        const [[west, south], [east, north]] = bounds!;
        expect(west).toBeLessThan(0);
        expect(south).toBeLessThan(0);
        expect(east).toBeGreaterThan(1);
        expect(north).toBeGreaterThan(2);
    });

    test('has nothing to frame when nothing is placed', () => {
        const placed = placeLayer([], rows([['2024-03-01T05:00:00', 'Velvet Orchard']]));
        expect(placed.count).toBe(0);
        expect(placed.groups).toEqual([]);
        expect(mappedBounds({ listening: placed })).toBeNull();
        expect(mappedBounds({})).toBeNull();
    });
});

describe('combineMapped', () => {
    const day = [track('2024-03-01')];
    const placed = {
        listening: placeLayer(
            day,
            rows([
                ['2024-03-01T12:00:00', 'Velvet Orchard'],
                ['2024-03-01T14:00:00', 'Amber Static'],
            ])
        ),
        messages: placeLayer(day, rows([['2024-03-01T13:00:00', 'Sam']], REPLAY_KIND.received)),
        activity: placeLayer(day, rows([['2024-03-01T15:00:00', 'search']], REPLAY_KIND.search)),
    };
    const index = (layer: (typeof MAPPED_LAYERS)[number]) => MAPPED_LAYERS.indexOf(layer);

    test('merges the modules shown, oldest first', () => {
        const mapped = combineMapped(placed, MAPPED_LAYERS);
        expect(mapped.count).toBe(4);
        expect(Array.from(mapped.layer)).toEqual([
            index('listening'),
            index('messages'),
            index('listening'),
            index('activity'),
        ]);
        expect(Array.from(mapped.row)).toEqual([0, 0, 1, 0]);
        expect(Array.from(mapped.kind)).toEqual([
            REPLAY_KIND.play,
            REPLAY_KIND.received,
            REPLAY_KIND.play,
            REPLAY_KIND.search,
        ]);
        expect(placed.listening.groups[mapped.group[2]]).toBe('Amber Static');
    });

    test('piles the modules up together, so none hides another', () => {
        const mapped = combineMapped(placed, MAPPED_LAYERS);
        const at = positions(mapped, 3);
        // All four at (1, 2): the first stays, the others move off it.
        expect(at[0]).toBeCloseTo(1, 9);
        expect(at[1]).toBeCloseTo(2, 9);
        const spots = new Set(
            [0, 1, 2, 3].map((i) => `${at[i * 2].toFixed(7)},${at[i * 2 + 1].toFixed(7)}`)
        );
        expect(spots.size).toBe(4);
        // The placed spots themselves are left as they were.
        expect(placed.messages.lon[0]).toBe(1);
    });

    test('leaves out the modules switched off', () => {
        const mapped = combineMapped(placed, ['messages']);
        expect(mapped.count).toBe(1);
        expect(mapped.layer[0]).toBe(index('messages'));
        // Alone on its spot, it stays on it.
        expect(positions(mapped, 3)[0]).toBe(1);
        expect(combineMapped(placed, []).count).toBe(0);
    });
});

/** Every mark of `mapped` laid out at `spacing`, as [lon, lat] pairs. */
function positions(mapped: MappedDataset, spacing: number): Float64Array {
    const out = new Float64Array(mapped.count * 2);
    layoutMarks(
        mapped,
        spacing,
        Array.from({ length: mapped.count }, (_, i) => i),
        out
    );
    return out;
}

/** The marks at `points`, one module, piled up. */
const pile = (points: [number, number][]) =>
    combineMapped({ listening: layer(points.map(([lon, lat]) => [lon, lat, 'A'])) }, ['listening']);

/** Where mark `i` is drawn, in screen pixels from its pile's spot at the deepest zoom (y up). */
function offsetPx(mapped: MappedDataset, at: Float64Array, i: number): [number, number] {
    const perPx = degreesPerPixel(MAPPED_MAX_ZOOM);
    const lat = mapped.spotLat[i];
    return [
        (at[i * 2] - mapped.spotLon[i]) / perPx,
        (at[i * 2 + 1] - lat) / (perPx * Math.cos((lat * Math.PI) / 180)),
    ];
}

describe('layoutMarks', () => {
    const SPACING = 3;

    test('leaves the first mark on its spot and spreads the next ones round it', () => {
        const mapped = pile([
            [2, 0],
            [2, 0],
            [2, 0],
            [2, 0],
            [5, 1],
        ]);
        const at = positions(mapped, SPACING);
        expect(at[0]).toBe(2);
        expect(at[1]).toBe(0);
        // A mark alone on its spot does not move.
        expect(at[8]).toBe(5);
        expect(at[9]).toBe(1);
        // The k-th neighbour sits spacing·√k pixels out at the deepest zoom.
        for (const k of [1, 2, 3]) {
            expect(Math.hypot(...offsetPx(mapped, at, k))).toBeCloseTo(SPACING * Math.sqrt(k), 6);
        }
        // Each in its own direction.
        const angles = [1, 2, 3].map((k) => Math.atan2(...offsetPx(mapped, at, k)));
        expect(new Set(angles.map((a) => a.toFixed(3))).size).toBe(3);
    });

    test('counts marks a few metres apart as one spot', () => {
        const mapped = pile([
            [2, 0],
            [2 + 2e-5, 0],
        ]);
        const at = positions(mapped, SPACING);
        expect(Math.hypot(...offsetPx(mapped, at, 1))).toBeCloseTo(SPACING, 6);
    });

    test('keeps a pile round on screen away from the equator', () => {
        const mapped = pile(Array.from({ length: 8 }, (): [number, number] => [10, 60]));
        const at = positions(mapped, SPACING);
        for (let k = 1; k < 8; k++) {
            expect(Math.hypot(...offsetPx(mapped, at, k))).toBeCloseTo(SPACING * Math.sqrt(k), 6);
        }
    });

    test('packs a big pile so neighbours sit about PILE_NEIGHBOUR spacings apart', () => {
        const mapped = pile(Array.from({ length: 1500 }, (): [number, number] => [2.35, 48]));
        const at = positions(mapped, SPACING);
        const px = Array.from({ length: mapped.count }, (_, i) => offsetPx(mapped, at, i));
        const nearest = px.map(([x, y], i) => {
            let best = Infinity;
            px.forEach(([u, v], j) => {
                if (j !== i) best = Math.min(best, Math.hypot(x - u, y - v));
            });
            return best;
        });
        nearest.sort((a, b) => a - b);
        // None closer than one spacing (the first two round the spot)...
        expect(nearest[0]).toBeGreaterThanOrEqual(SPACING * 0.999);
        // ...and most of them PILE_NEIGHBOUR spacings from the nearest.
        const median = nearest[nearest.length >> 1];
        expect(median / SPACING).toBeCloseTo(PILE_NEIGHBOUR, 1);
        // As tight as that: 1,500 marks in a disc √1499 spacings across.
        const far = Math.max(...px.map(([x, y]) => Math.hypot(x, y)));
        expect(far).toBeCloseTo(SPACING * Math.sqrt(1499), 3);
    });
});

/** A module laid out by hand: one mark per point, unspread. */
function layer(points: [number, number, string][]): PlacedLayer {
    const groups: string[] = [];
    const group = points.map(([, , name]) => {
        if (!groups.includes(name)) groups.push(name);
        return groups.indexOf(name);
    });
    return {
        count: points.length,
        ms: Float64Array.from(points, (_, i) => i),
        lon: Float64Array.from(points, ([lon]) => lon),
        lat: Float64Array.from(points, ([, lat]) => lat),
        group: Uint32Array.from(group),
        kind: new Uint8Array(points.length),
        row: Uint32Array.from(points, (_, i) => i),
        groups,
    };
}

describe('tallyInView', () => {
    const plays = layer([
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

    test('ranks the groups by their marks in view, not by all their marks', () => {
        const tally = tallyInView(plays, paris, 2);
        expect(tally.count).toBe(4);
        expect(tally.groups).toBe(3);
        expect(tally.top).toEqual([
            { group: 0, count: 2 },
            // Tied with Cobalt Sundays: by name.
            { group: 2, count: 1 },
        ]);
        expect(tally.others).toEqual({ groups: 1, count: 1 });
    });

    test('counts every mark when there is no view yet', () => {
        const tally = tallyInView(plays, null, 1);
        expect(tally.count).toBe(7);
        expect(tally.top).toEqual([{ group: 2, count: 4 }]);
        expect(tally.others).toEqual({ groups: 2, count: 3 });
    });

    test('finds the marks in a copy of the world west of -180', () => {
        const wrapped = { west: 2.2 - 360, south: 48.8, east: 2.5 - 360, north: 48.9 };
        expect(tallyInView(plays, wrapped, 3).count).toBe(4);
    });

    test('counts everything once the view spans the whole world', () => {
        const world = { west: -300, south: -85, east: 300, north: 85 };
        expect(tallyInView(plays, world, 3).count).toBe(7);
    });

    test('has nothing to rank in an empty part of the map', () => {
        const sea = { west: -30, south: 30, east: -20, north: 40 };
        expect(tallyInView(plays, sea, 3)).toEqual({
            count: 0,
            groups: 0,
            top: [],
            others: { groups: 0, count: 0 },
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

    test('lets a group keep its slot while it stays on top, and gives a newcomer a free one', () => {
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
