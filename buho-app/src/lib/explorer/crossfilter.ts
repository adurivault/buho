/**
 * The cross-filtering every Explorer runs over its in-memory points, as plain
 * functions over plain data. `Explorer` (`explorer.svelte.ts`) keeps the state
 * and decides when to call them.
 *
 * The points are loaded once; filters never go back to DuckDB. On each change
 * the points that match are marked (the constellation dims the rest) and the
 * breakdowns are rebuilt in one pass, so a brush stays immediate.
 */
import type { FilterState } from '#lib/types/filters.ts';
import { filterValue } from '#lib/utils/filters.ts';

/** One slice of a breakdown pie: a dimension's value and what it weighs. */
export interface DimensionSlice {
    value: string;
    amount: number;
}

/** What the cross-filter reads of a point: a day on x, an hour on y, and whether it matches. */
export interface CrossfilterPoint {
    x: number;
    y: number;
    matched: boolean;
}

/**
 * One criterion a point has to pass. `key` names the dimension it filters, so a
 * breakdown of that dimension can ignore it (see `breakdowns`); `value` is what
 * it holds, to tell a changed criterion from the same one built again.
 */
export interface CrossfilterTest<P> {
    key: string;
    value: unknown;
    pass: (point: P) => boolean;
}

/** A dimension filtered by value: its filter key, and the point field holding the value. */
export interface ValueDimension<P> {
    key: string;
    field: keyof P & string;
}

/** The visible time/hour window (the brush), or null on an axis left whole. */
export interface ViewWindow {
    time: [number, number] | null;
    hour: [number, number] | null;
}

/** One test per dimension that currently has a value filter. */
export function valueTests<P>(
    filters: FilterState,
    dimensions: ValueDimension<P>[]
): CrossfilterTest<P>[] {
    return dimensions.flatMap(({ key, field }) => {
        const value = filterValue(filters, key);
        return value === null ? [] : [{ key, value, pass: (point: P) => point[field] === value }];
    });
}

export function passesAll<P>(point: P, tests: CrossfilterTest<P>[]): boolean {
    for (const test of tests) if (!test.pass(point)) return false;
    return true;
}

/**
 * The rule behind "each breakdown ignores its own filter", for one point:
 * `null` if it passes every test, the key of the one test it fails, or `false`
 * if it fails more than one. A point then counts toward a dimension when the
 * result is `null` or that dimension's key.
 */
export function soleFailure<P>(point: P, tests: CrossfilterTest<P>[]): string | null | false {
    let failed: string | null = null;
    for (const test of tests) {
        if (test.pass(point)) continue;
        if (failed !== null) return false;
        failed = test.key;
    }
    return failed;
}

export function inWindow(point: CrossfilterPoint, window: ViewWindow): boolean {
    const { time, hour } = window;
    if (time && (point.x < time[0] || point.x > time[1])) return false;
    if (hour && (point.y < hour[0] || point.y > hour[1])) return false;
    return true;
}

/**
 * Set `matched` on every point, in place: the constellation keeps one array for
 * the page's lifetime and redraws on a version bump, rather than rebuilding its
 * index for a new one.
 */
export function markMatched<P extends CrossfilterPoint>(
    points: P[],
    tests: CrossfilterTest<P>[]
): void {
    for (const point of points) point.matched = passesAll(point, tests);
}

/** A dimension read as numbers, once its bars are cut (see `numeric.ts`). */
export interface BarredDimension {
    key: string;
    /** How many bars it has. */
    count: number;
    /** The bar of each point, in the points' order; `count` for one without a reading. */
    barAt: Uint16Array;
}

export interface BreakdownOptions<P> {
    tests: CrossfilterTest<P>[];
    /** The dimensions to break down. Their `key` is matched against the tests'. */
    dimensions: ValueDimension<P>[];
    barred?: BarredDimension[];
    window: ViewWindow;
    /** What a point weighs: 1 to count it, or its minutes, km… */
    weight: (point: P) => number;
}

export interface Breakdowns {
    /** What each value weighs, by dimension key. */
    values: Record<string, Map<string, number>>;
    /** What each bar weighs, by dimension key, then the points without a reading. */
    bars: Record<string, Float64Array>;
}

/**
 * Every breakdown in a single pass over the points in the window.
 *
 * Each breakdown ignores its own filter, the way a filtered bar chart keeps its
 * other bars: a point counts toward a dimension if it passes every test, or
 * fails only that dimension's. So selecting "Monday" leaves the day-of-week pie
 * whole — Monday highlighted — while every other pie narrows to Mondays.
 */
export function breakdowns<P extends CrossfilterPoint>(
    points: P[],
    { tests, dimensions, barred = [], window, weight }: BreakdownOptions<P>
): Breakdowns {
    const values = Object.fromEntries(
        dimensions.map(({ key }) => [key, new Map<string, number>()])
    );
    const bars = Object.fromEntries(
        barred.map(({ key, count }) => [key, new Float64Array(count + 1)])
    );
    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (!inWindow(point, window)) continue;
        const failed = soleFailure(point, tests);
        if (failed === false) continue;
        const amount = weight(point);
        for (const { key, field } of dimensions) {
            if (failed !== null && failed !== key) continue;
            const value = point[field] as string;
            values[key].set(value, (values[key].get(value) ?? 0) + amount);
        }
        for (const { key, barAt } of barred) {
            if (failed !== null && failed !== key) continue;
            bars[key][barAt[i]] += amount;
        }
    }
    return { values, bars };
}

/** The `limit` largest values as pie slices, the rest folded into "Other". */
export function topNSlices(totals: Map<string, number>, limit: number): DimensionSlice[] {
    const sorted = [...totals]
        .map(([value, amount]) => ({ value, amount }))
        .sort((a, b) => b.amount - a.amount);
    const slices = sorted.slice(0, limit);
    const other = sorted.slice(limit).reduce((sum, slice) => sum + slice.amount, 0);
    if (other > 0) slices.push({ value: 'Other', amount: other });
    return slices;
}

/** DuckDB's DAYOFWEEK (0 = Sunday … 6 = Saturday) as a short name. */
export const dowLabel = (value: string): string =>
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][Number(value)] ?? value;
