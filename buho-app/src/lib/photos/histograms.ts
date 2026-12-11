/**
 * Binning for the explorer's small histograms.
 *
 * A histogram is a list of edges: bin `i` holds the values from `edges[i]` up
 * to `edges[i + 1]`, and the two end bins also take whatever lies beyond, so
 * a range picked on an end bin stays open on that side.
 *
 * Photos' scores are lopsided: a few photos sit far out, and equal-width bins
 * across the whole range would leave most of them empty. So a score's edges
 * run evenly from its 1st to its 99th percentile.
 *
 * Pure: no DOM.
 */
import type { NumericRangeFilterValue } from '#lib/types/filters.ts';

export interface ScoreDomain {
    lo: number;
    hi: number;
}

/** A score's range for binning, from the values it has (NaN for none). */
export function scoreDomain(values: ArrayLike<number>): ScoreDomain | null {
    const present: number[] = [];
    for (let i = 0; i < values.length; i++) if (!Number.isNaN(values[i])) present.push(values[i]);
    if (!present.length) return null;
    present.sort((a, b) => a - b);
    const at = (q: number) => present[Math.min(present.length - 1, Math.floor(q * present.length))];
    let lo = at(0.01);
    let hi = at(0.99);
    if (hi <= lo) {
        lo = present[0];
        hi = present[present.length - 1];
    }
    if (hi <= lo) hi = lo + 1;
    return { lo, hi };
}

/** `bins` equal bins across a domain. */
export function equalEdges(domain: ScoreDomain, bins: number): number[] {
    const step = (domain.hi - domain.lo) / bins;
    return Array.from({ length: bins + 1 }, (_, i) => domain.lo + i * step);
}

/** The bin a value falls in, whatever lies beyond in the end bins. */
export function binIndex(value: number, edges: readonly number[]): number {
    const last = edges.length - 2;
    if (value < edges[1]) return 0;
    if (value >= edges[last]) return last;
    let lo = 1;
    let hi = last;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (edges[mid] <= value) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

/** Where a value sits along the histogram, as a share of its width. */
export function position(value: number, edges: readonly number[]): number {
    const bins = edges.length - 1;
    const bin = binIndex(value, edges);
    const within = (value - edges[bin]) / (edges[bin + 1] - edges[bin] || 1);
    return Math.min(1, Math.max(0, (bin + Math.min(1, Math.max(0, within))) / bins));
}

/** The values a run of bins stands for; open on a side that reaches an end. */
export function binsToRange(
    first: number,
    last: number,
    edges: readonly number[]
): NumericRangeFilterValue {
    const [a, b] = first <= last ? [first, last] : [last, first];
    const bins = edges.length - 1;
    return {
        min: a <= 0 ? null : edges[a],
        max: b >= bins - 1 ? null : edges[b + 1],
    };
}

/** The bins a range covers, for drawing it back. */
export function rangeToBins(
    range: NumericRangeFilterValue,
    edges: readonly number[]
): [number, number] {
    const bins = edges.length - 1;
    const first = range.min == null ? 0 : binIndex(range.min, edges);
    const last = range.max == null ? bins - 1 : binIndex(range.max, edges) - 1;
    return [Math.max(0, first), Math.min(bins - 1, Math.max(first, last))];
}

/** Whether a value is inside a range picked on the histogram. */
export function inRange(value: number, range: NumericRangeFilterValue): boolean {
    if (Number.isNaN(value)) return false;
    if (range.min != null && value < range.min) return false;
    if (range.max != null && value >= range.max) return false;
    return true;
}
