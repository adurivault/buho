import { describe, it, expect } from 'vitest';
import {
    HitGrid,
    MIN_REACH_M,
    frameFor,
    groupShapes,
    highlights,
    kindCount,
    labelIndex,
    project,
    toShapes,
} from './traceShapes';
import type { RelativeTrack } from './relativeTraces';
import { ACTIVITY_KINDS, ACTIVITY_OTHER } from '#lib/data/queries/positionsQueries.ts';
import { weekdayName } from '#lib/calendar/dates.ts';

const RUNNING = ACTIVITY_KINDS.indexOf('Running');
const CYCLING = ACTIVITY_KINDS.indexOf('Cycling');

/** A track through `points` (metres), every leg of `kind`, gaps after the listed indices. */
function track(
    day: string,
    points: Array<[number, number]>,
    { kind = ACTIVITY_OTHER, gaps = [] as number[], key = day } = {}
): RelativeTrack {
    const n = points.length;
    const gapAfter = new Uint8Array(n);
    for (const g of gaps) gapAfter[g] = 1;
    return {
        key,
        day,
        times: Float32Array.from(points, (_, i) => i * 10),
        xs: Float32Array.from(points, (p) => p[0]),
        ys: Float32Array.from(points, (p) => p[1]),
        gapAfter,
        activity: new Uint8Array(n).fill(kind),
        originLat: 48.85,
        originLon: 2.35,
        startCity: 'Paris',
    };
}

describe('toShapes', () => {
    it('re-anchors each trace on its own first point', () => {
        // A snapped origin leaves the first point a few metres off (0, 0).
        const { shapes } = toShapes([
            track('2024-01-01', [
                [12, -8],
                [1012, -8],
                [12, -8],
            ]),
        ]);
        expect(shapes[0].xs[0]).toBe(0);
        expect(shapes[0].ys[0]).toBe(0);
        expect(shapes[0].xs[1]).toBe(1000);
        expect(shapes[0].reachM).toBe(1000);
        expect(shapes[0].farIndex).toBe(1);
    });

    it('measures the ground covered, leaving tracking gaps out', () => {
        const { shapes } = toShapes([
            track(
                '2024-01-01',
                [
                    [0, 0],
                    [0, 1000],
                    [0, 5000],
                    [0, 6000],
                ],
                { gaps: [1] }
            ),
        ]);
        expect(shapes[0].lengthM).toBe(2000);
        expect(shapes[0].reachM).toBe(6000);
    });

    it('leaves out the traces that never got far from their start, and counts them', () => {
        const { shapes, stayed } = toShapes([
            track('2024-01-01', [
                [0, 0],
                [MIN_REACH_M - 50, 0],
            ]),
            track('2024-01-02', [
                [0, 0],
                [MIN_REACH_M + 50, 0],
            ]),
        ]);
        expect(shapes.map((s) => s.day)).toEqual(['2024-01-02']);
        expect(stayed).toBe(1);
    });

    it('keeps the kind that covered the most ground, never the catch-all', () => {
        const tr = track('2024-01-01', [
            [0, 0],
            [3000, 0],
            [3500, 0],
        ]);
        tr.activity[0] = ACTIVITY_OTHER;
        tr.activity[1] = CYCLING;
        expect(toShapes([tr]).shapes[0].kind).toBe(CYCLING);
    });
});

describe('project', () => {
    // East 1 km and back, with a detour south of the line on the way out —
    // on the right of the direction of travel.
    const [shape] = toShapes([
        track('2024-01-01', [
            [0, 0],
            [500, -200],
            [1000, 0],
            [0, 0],
        ]),
    ]).shapes;

    it('turns the farthest point due north in the drop', () => {
        const p = project(shape, 'drop', 'real');
        expect(p.xs[2]).toBeCloseTo(0, 3);
        expect(p.ys[2]).toBeCloseTo(1000, 3);
    });

    it('turns without mirroring: what was on the right stays on the right', () => {
        const p = project(shape, 'drop', 'real');
        expect(p.xs[1]).toBeCloseTo(200, 3);
        expect(p.ys[1]).toBeCloseTo(500, 3);
    });

    it('scales by the reach so every farthest point lands on 1', () => {
        const p = project(shape, 'drop', 'reach');
        expect(p.ys[2]).toBeCloseTo(1, 5);
        expect(p.xs[1]).toBeCloseTo(0.2, 5);
    });

    it('keeps the real bearing in the compass', () => {
        const p = project(shape, 'compass', 'real');
        expect(p.xs[2]).toBeCloseTo(1000, 3);
        expect(p.ys[2]).toBeCloseTo(0, 3);
    });
});

describe('frameFor', () => {
    const { shapes } = toShapes([
        track('2024-01-01', [
            [0, 0],
            [0, 1000],
        ]),
        track('2024-01-02', [
            [0, 0],
            [400, 1000],
            [0, 2000],
        ]),
    ]);
    const idx = [0, 1];

    it('frames the compass as a square around the start', () => {
        const projected = shapes.map((s) => project(s, 'compass', 'reach'));
        expect(frameFor(shapes, projected, idx, 'compass', 'reach')).toEqual({
            halfWidth: 1,
            bottom: -1,
            top: 1,
        });
    });

    it('keeps a margin behind the start and a minimum width in the drop', () => {
        const projected = shapes.map((s) => project(s, 'drop', 'reach'));
        const f = frameFor(shapes, projected, idx, 'drop', 'reach');
        expect(f.top).toBe(1);
        expect(f.bottom).toBeCloseTo(-0.1);
        expect(f.halfWidth).toBeGreaterThanOrEqual(0.3);
        expect(f.halfWidth).toBeLessThanOrEqual(1);
    });

    it('frames real distances on the reach of the bulk of the traces', () => {
        const projected = shapes.map((s) => project(s, 'compass', 'real'));
        expect(frameFor(shapes, projected, idx, 'compass', 'real').top).toBe(1000);
    });
});

describe('groupShapes', () => {
    const line = (day: string, kind = ACTIVITY_OTHER): RelativeTrack =>
        track(
            day,
            [
                [0, 0],
                [0, 1000],
            ],
            { kind }
        );
    const { shapes } = toShapes([
        line('2024-01-07'), // a Sunday
        line('2024-01-01', RUNNING), // a Monday
        line('2023-06-05', CYCLING), // a Monday
        line('2024-01-02', RUNNING), // a Tuesday
    ]);

    it('puts everything in one unlabelled group together', () => {
        expect(groupShapes(shapes, 'together')).toEqual([
            { key: 'all', label: '', indices: [0, 1, 2, 3] },
        ]);
    });

    it('splits by weekday, Monday first, skipping the empty ones', () => {
        const groups = groupShapes(shapes, 'weekday');
        expect(groups.map((g) => g.key)).toEqual(['0', '1', '6']);
        expect(groups[0].label).toBe(weekdayName(0));
        expect(groups[0].indices).toEqual([1, 2]);
    });

    it('splits by year, oldest first', () => {
        expect(groupShapes(shapes, 'year').map((g) => g.label)).toEqual(['2023', '2024']);
    });

    it('splits by kind, busiest first and the catch-all last', () => {
        expect(groupShapes(shapes, 'kind').map((g) => g.label)).toEqual([
            'Running',
            'Cycling',
            'Other',
        ]);
        expect(kindCount(shapes)).toBe(2);
    });
});

describe('highlights and labels', () => {
    const { shapes } = toShapes([
        track('2024-01-01', [
            [0, 0],
            [0, 5000],
        ]),
        track('2024-01-02', [
            [0, 0],
            [0, 2000],
            [0, 0],
            [0, 2000],
            [0, 0],
            [0, 2000],
        ]),
    ]);

    it('picks the farthest or the longest, most first', () => {
        expect(highlights(shapes, [0, 1], 'farthest', 1)).toEqual([0]);
        expect(highlights(shapes, [0, 1], 'longest', 2)).toEqual([1, 0]);
        expect(highlights(shapes, [0, 1], 'none', 2)).toEqual([]);
    });

    it('labels a drop at its widest point and a compass trace at its farthest', () => {
        const [shape] = toShapes([
            track('2024-01-01', [
                [0, 0],
                [-300, 400],
                [0, 1000],
            ]),
        ]).shapes;
        expect(labelIndex(shape, project(shape, 'drop', 'reach'), 'drop')).toBe(1);
        expect(labelIndex(shape, project(shape, 'compass', 'reach'), 'compass')).toBe(2);
    });
});

describe('HitGrid', () => {
    it('finds the segment under the pointer, including the middle of a long one', () => {
        const grid = new HitGrid(400, 300);
        grid.add(7, 10, 150, 390, 150);
        grid.add(3, 200, 10, 200, 40);
        expect(grid.nearest(100, 154, 8)).toBe(7);
        expect(grid.nearest(203, 25, 8)).toBe(3);
        expect(grid.nearest(100, 100, 8)).toBe(-1);
    });

    it('files a segment that only partly crosses the canvas', () => {
        const grid = new HitGrid(100, 100);
        grid.add(1, -500, 50, 50, 50);
        expect(grid.nearest(20, 52, 5)).toBe(1);
    });

    it('prefers the nearer of two candidates', () => {
        const grid = new HitGrid(100, 100);
        grid.add(1, 0, 50, 100, 50);
        grid.add(2, 0, 54, 100, 54);
        expect(grid.nearest(50, 53, 8)).toBe(2);
    });
});
