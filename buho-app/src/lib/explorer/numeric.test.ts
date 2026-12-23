import { describe, expect, it } from 'vitest';
import {
    barCount,
    barOf,
    barsLabel,
    barsOfRange,
    barTicks,
    buildBars,
    heightOf,
    rangeOfBars,
    rangeTest,
} from './numeric';

const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('buildBars', () => {
    it('gives every step between the lowest and the highest reading a bar', () => {
        expect(buildBars([2019, 2022, NaN, 2020]).edges).toEqual([2019, 2020, 2021, 2022, 2023]);
        // Tenths: 4.5 to 4.8, whatever the float arithmetic makes of them.
        expect(buildBars([4.52, 4.8, 4.61], { perUnit: 10 }).edges).toEqual([45, 46, 47, 48, 49]);
    });

    it('widens the bars as the readings grow', () => {
        const { edges } = buildBars(run(1, 1000), { widening: true });
        expect(edges.slice(0, 4)).toEqual([1, 2, 3, 4]);
        const widths = edges.slice(1).map((edge, i) => edge - edges[i]);
        expect(widths.every((width, i) => i === 0 || width >= widths[i - 1] - 1)).toBe(true);
        expect(edges.length - 1).toBeLessThanOrEqual(64);
        expect(edges.length - 1).toBeGreaterThan(50);
    });

    it('widens them no more than it has to', () => {
        // Few enough for a bar each.
        expect(buildBars(run(0, 20), { widening: true }).edges).toEqual(run(0, 21));
        // Far from zero, the bars come out all but equal.
        const { edges } = buildBars(run(1000, 1500), { widening: true });
        const widths = edges.slice(1).map((edge, i) => edge - edges[i]);
        expect(Math.max(...widths)).toBeLessThan(2 * Math.min(...widths));
        // Below zero, they still fit.
        const below = buildBars(run(-300, 4000), { widening: true });
        expect(barCount(below)).toBeLessThanOrEqual(64);
        expect(barOf(-300, below)).toBe(0);
    });

    it('folds the strays into the end bars', () => {
        const readings = [-500, ...run(1, 10).flatMap((n) => new Array<number>(50).fill(n)), 9000];
        const bars = buildBars(readings, { tails: 0.005 });
        expect(bars).toMatchObject({ below: true, above: true });
        expect(bars.edges).toEqual(run(1, 11));
        expect(barOf(-500, bars)).toBe(0);
        expect(barOf(9000, bars)).toBe(9);
    });

    it('never cuts more equal bars than can be drawn', () => {
        const bars = buildBars([0, 5000]);
        expect(barCount(bars)).toBeLessThanOrEqual(64);
        expect(barOf(5000, bars)).toBe(barCount(bars) - 1);
    });

    it('has no bar without a reading', () => {
        const bars = buildBars([NaN, NaN]);
        expect(barCount(bars)).toBe(0);
        expect(barOf(3, bars)).toBe(-1);
        expect(barTicks(bars, 100)).toEqual([]);
    });
});

describe('barOf', () => {
    it('finds the bar whose edges hold the reading', () => {
        const bars = buildBars(run(1, 500), { widening: true });
        for (const value of [1, 7, 48, 120, 500]) {
            const bar = barOf(value, bars);
            expect(bars.edges[bar]).toBeLessThanOrEqual(value);
            expect(bars.edges[bar + 1]).toBeGreaterThan(value);
        }
        expect(barOf(NaN, bars)).toBe(-1);
    });
});

describe('ranges', () => {
    const bars = buildBars([4, 4.6, 5.2], { perUnit: 10 });

    it('go from bars to a range and back', () => {
        const range = rangeOfBars(bars, 2, 5);
        expect(range).toEqual({ min: 4.2, max: 4.6 });
        expect(barsOfRange(bars, range)).toEqual([2, 5]);
    });

    it('stay open where the end bar took the strays', () => {
        const folded = buildBars(
            [...new Array<number>(400).fill(5), ...new Array<number>(400).fill(6), 90],
            {
                tails: 0.005,
            }
        );
        expect(rangeOfBars(folded, 1, 1)).toEqual({ min: 6, max: null });
        expect(rangeOfBars(folded, 0, 0)).toEqual({ min: 5, max: 6 });
        expect(barsOfRange(folded, { min: 6, max: null })).toEqual([1, 1]);
    });

    it('hold exactly the readings of their bars', () => {
        const readings = run(380, 540).map((n) => n / 100);
        const holds = rangeTest(rangeOfBars(bars, 2, 5), 10);
        for (const reading of readings) {
            const step = Math.round(reading * 10);
            expect(holds(reading)).toBe(step >= 42 && step < 46);
        }
        expect(holds(null)).toBe(false);
        expect(rangeTest({ min: null, max: null })(NaN)).toBe(false);
    });
});

describe('heightOf', () => {
    it('is the tallest bar, or cuts the one that dwarfs the rest', () => {
        expect(heightOf([3, 9, 4])).toBe(9);
        expect(heightOf([2, 200, 4])).toBe(6);
        expect(heightOf([0, 200, 0])).toBe(200);
        expect(heightOf([])).toBe(0);
    });
});

describe('barsLabel', () => {
    it('names one reading, or both ends of a run', () => {
        const years = buildBars([2019, 2023]);
        expect(barsLabel(years, 0, 0, { format: String })).toBe('2019');
        expect(barsLabel(years, 1, 3, { format: String })).toBe('2020–2022');
        const speeds = buildBars([4, 5], { perUnit: 10 });
        expect(barsLabel(speeds, 6, 6, { unit: 'km/h' })).toBe(`${(4.6).toLocaleString()} km/h`);
    });

    it('says an end bar is open', () => {
        const readings = [-9, ...run(1, 5).flatMap((n) => new Array<number>(100).fill(n)), 99];
        const bars = buildBars(readings, { tails: 0.01 });
        expect(barsLabel(bars, 0, 1)).toBe('≤ 2');
        expect(barsLabel(bars, 3, 4)).toBe('4+');
        expect(barsLabel(bars, 0, 4)).toBe('Every reading');
    });
});

describe('barTicks', () => {
    const labels = (...args: Parameters<typeof barTicks>) => barTicks(...args).map((t) => t.label);

    it('writes round values, fewer where there is less room', () => {
        const years = buildBars(run(2010, 2024));
        expect(labels(years, 120, { format: String })).toEqual(['2010', '2015', '2020']);
        expect(labels(years, 60, { format: String }).length).toBeLessThan(3);
        expect(barTicks(years, 0)).toEqual([]);
    });

    it('puts the powers of ten first where the bars widen', () => {
        const bars = buildBars(run(1, 900), { widening: true });
        expect(labels(bars, 140)).toEqual(['1', '10', '100', '500']);
    });

    it('keeps one round value where no two fit', () => {
        const bars = buildBars([30, 2100]);
        expect(labels(bars, 60)).toEqual([(2000).toLocaleString()]);
    });

    it('takes the ticks a dimension asks for, inside its axis', () => {
        const compass = buildBars(
            run(0, 35).map((n) => n * 10),
            { perUnit: 0.1 }
        );
        const ticks: [number, string][] = [
            [0, 'N'],
            [180, 'S'],
            [90, 'E'],
            [270, 'W'],
            [360, 'N'],
        ];
        expect(labels(compass, 160, { ticks })).toEqual(['N', 'E', 'S', 'W']);
    });

    it('never lets two labels touch, or run past the bars', () => {
        for (const width of [60, 100, 180]) {
            const ticks = barTicks(buildBars(run(1, 5000), { widening: true }), width);
            ticks.forEach(({ x, label }, i) => {
                const half = (label.length * 6.5) / 2;
                expect(x - half).toBeGreaterThanOrEqual(0);
                expect(x + half).toBeLessThanOrEqual(width);
                if (i > 0) expect(x - ticks[i - 1].x).toBeGreaterThan(half);
            });
        }
    });
});
