import { describe, expect, it } from 'vitest';
import {
    binIndex,
    binsToRange,
    equalEdges,
    inRange,
    position,
    rangeToBins,
    scoreDomain,
} from './histograms';

describe('score bins', () => {
    const values = Float64Array.from({ length: 101 }, (_, i) => i / 100);

    it('spans the 1st to the 99th percentile, unscored left out', () => {
        expect(scoreDomain([NaN, NaN])).toBeNull();
        // The far outlier does not stretch the range.
        const withOutlier = Float64Array.from([...values, 50, NaN]);
        expect(scoreDomain(withOutlier)).toEqual({ lo: 0.01, hi: 1 });
    });

    it('puts the outliers in the end bins', () => {
        const edges = equalEdges({ lo: 0, hi: 1 }, 10);
        expect(binIndex(-3, edges)).toBe(0);
        expect(binIndex(0.55, edges)).toBe(5);
        expect(binIndex(9, edges)).toBe(9);
        expect(position(0.55, edges)).toBeCloseTo(0.55);
    });

    it('turns a run of bins into a range, open where it reaches an end, and back', () => {
        const edges = equalEdges({ lo: 0, hi: 1 }, 10);
        const middle = binsToRange(5, 3, edges);
        expect(middle.min).toBeCloseTo(0.3);
        expect(middle.max).toBeCloseTo(0.6);
        expect(rangeToBins(middle, edges)).toEqual([3, 5]);
        const top = binsToRange(8, 9, edges);
        expect(top.max).toBeNull();
        expect(inRange(42, top)).toBe(true);
        expect(inRange(0.79, top)).toBe(false);
        expect(inRange(NaN, top)).toBe(false);
        expect(rangeToBins(top, edges)).toEqual([8, 9]);
    });
});
