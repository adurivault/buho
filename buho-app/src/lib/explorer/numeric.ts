/**
 * The arithmetic behind a dimension read as numbers (`BarDimension` in
 * `explorer.svelte.ts`): cutting its readings into bars, and turning a run of
 * bars into the range it filters on and back.
 *
 * Readings are rounded to the finest difference that means anything — a year, a
 * minute, a tenth of a km/h — and everything past that rounding counts in those
 * steps. A bar is a whole number of them, so its label can name the readings it
 * holds, both ends included.
 */
import { ticks as roundTicks } from 'd3';
import type { NumericRange } from '#lib/types/filters.ts';

export interface NumericScale {
    /** Steps in one unit: 10 to tell tenths apart, 0.1 to round to tens. 1 by default. */
    perUnit?: number;
    /**
     * Let the bars widen as the readings grow, where one step each would be too
     * many: 1, 2, 3… then 50–54, 1,000–1,080. For readings that run from one to
     * thousands, where equal bars would leave all but a few empty. Without it,
     * bars that are too many all get wider together.
     */
    widening?: boolean;
    /**
     * The share of the points, at each end, that the end bar takes in whatever
     * their reading: a few strays would otherwise squeeze everyone else.
     */
    tails?: number;
}

/** How a dimension's readings are cut, whatever the filters: the axis holds still under them. */
export interface Bars {
    /** The first step of each bar, then the first step past the last bar. */
    edges: number[];
    perUnit: number;
    /** Whether the first bar also holds lower readings, and the last one higher ones. */
    below: boolean;
    above: boolean;
}

/** As many bars as the narrowest chart has pixels for. */
const MAX_BARS = 64;

const stepOf = (value: number, perUnit: number): number => Math.round(value * perUnit);

export const barCount = ({ edges }: Bars): number => Math.max(0, edges.length - 1);

/** The edges from `first` past `last`, every bar `every` steps wide. */
function evenEdges(first: number, last: number, every = 1): number[] {
    const edges = [first];
    for (let edge = first; edge <= last; edges.push(edge)) edge += every;
    return edges;
}

/**
 * The same, each bar wider than the last by the smallest share that keeps them
 * under `MAX_BARS`. The growth counts from zero, or from the first step below it.
 */
function wideningEdges(first: number, last: number): number[] {
    const origin = Math.min(0, first);
    const grown = (share: number): number[] => {
        const edges = [first];
        for (let edge = first; edge <= last; edges.push(edge)) {
            edge = Math.max(edge + 1, origin + Math.round((edge - origin) * (1 + share)));
        }
        return edges;
    };
    let low = 0;
    let high = 1;
    for (let i = 0; i < 16; i++) {
        const middle = (low + high) / 2;
        if (grown(middle).length - 1 > MAX_BARS) low = middle;
        else high = middle;
    }
    return grown(high);
}

/** Cut the readings into bars; the ones that aren't numbers have none. */
export function buildBars(
    values: Iterable<number>,
    { perUnit = 1, widening = false, tails = 0 }: NumericScale = {}
): Bars {
    const counts = new Map<number, number>();
    let total = 0;
    for (const value of values) {
        if (!Number.isFinite(value)) continue;
        const step = stepOf(value, perUnit);
        counts.set(step, (counts.get(step) ?? 0) + 1);
        total += 1;
    }
    if (total === 0) return { edges: [], perUnit, below: false, above: false };

    const steps = [...counts.keys()].sort((a, b) => a - b);
    /** The first step reached once `tails` of the points are behind. */
    const past = (ordered: number[]): number => {
        let behind = 0;
        for (const step of ordered) {
            behind += counts.get(step)!;
            if (behind > total * tails) return step;
        }
        return ordered[ordered.length - 1];
    };
    const first = past(steps);
    const last = Math.max(first, past(steps.toReversed()));

    const every = Math.ceil((last - first + 1) / MAX_BARS);
    const edges =
        widening && every > 1 ? wideningEdges(first, last) : evenEdges(first, last, every);
    return { edges, perUnit, below: steps[0] < first, above: steps[steps.length - 1] > last };
}

/** The bar a reading falls in; -1 when it isn't a number. */
export function barOf(value: number, { edges, perUnit }: Bars): number {
    if (!Number.isFinite(value) || edges.length < 2) return -1;
    const step = stepOf(value, perUnit);
    let low = 0;
    let high = edges.length - 2;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (edges[middle] <= step) low = middle;
        else high = middle - 1;
    }
    return low;
}

/** The range two bars and everything between them hold, open where the end bar is. */
export function rangeOfBars(bars: Bars, first: number, last: number): NumericRange {
    const { edges, perUnit, below, above } = bars;
    return {
        min: below && first === 0 ? null : edges[first] / perUnit,
        max: above && last === barCount(bars) - 1 ? null : edges[last + 1] / perUnit,
    };
}

/** The first and last bars a range holds. */
export function barsOfRange(bars: Bars, { min, max }: NumericRange): [number, number] {
    const last = max === null ? barCount(bars) - 1 : barOf(max - 1 / bars.perUnit, bars);
    return [min === null ? 0 : barOf(min, bars), last];
}

/**
 * Whether a reading is in a range: from its `min`, up to its `max` but without
 * it, both on whole steps. Nothing contains a reading that isn't a number.
 */
export function rangeTest(
    { min, max }: NumericRange,
    perUnit = 1
): (value: number | null) => boolean {
    const from = min === null ? -Infinity : stepOf(min, perUnit);
    const to = max === null ? Infinity : stepOf(max, perUnit);
    return (value) => {
        if (value === null || !Number.isFinite(value)) return false;
        const step = stepOf(value, perUnit);
        return step >= from && step < to;
    };
}

/** How many times the second tallest bar the tallest may be before it is cut. */
const DWARFING = 4;

/**
 * What the full height of the chart stands for: its tallest bar, unless that one
 * dwarfs every other — hours at 0 km/h, a watch's fixed window. It is then cut
 * a little above the second, which leaves the rest a shape to read and pick from.
 */
export function heightOf(amounts: number[]): number {
    let tallest = 0;
    let second = 0;
    for (const amount of amounts) {
        if (amount > tallest) [tallest, second] = [amount, tallest];
        else if (amount > second) second = amount;
    }
    return second > 0 && tallest > DWARFING * second ? second * 1.5 : tallest;
}

/** How a dimension writes its readings. */
export interface NumericFormat {
    /** One reading; grouped digits by default, which a year isn't. */
    format?: (value: number) => string;
    /** Said once, after the reading or the two ends of a bar. */
    unit?: string;
    /** The ticks worth having, the most useful first; round numbers by default. */
    ticks?: [value: number, label: string][];
}

const grouped = (value: number) => value.toLocaleString();

/** What a run of bars holds, in words: "4.6 km/h", "50–54", "1,200+". */
export function barsLabel(
    { edges, perUnit, below, above }: Bars,
    first: number,
    last: number,
    { format = grouped, unit }: NumericFormat = {}
): string {
    const from = edges[first];
    const to = edges[last + 1] - 1;
    const write = (step: number) => format(step / perUnit);
    const openLow = below && first === 0;
    const openHigh = above && last === edges.length - 2;
    let text = from === to ? write(from) : `${write(from)}–${write(to)}`;
    if (openLow && openHigh) return 'Every reading';
    if (openLow) text = `≤ ${write(to)}`;
    if (openHigh) text = `${write(from)}+`;
    return unit ? `${text} ${unit}` : text;
}

export interface BarTick {
    label: string;
    /** Its middle, in px from the left. */
    x: number;
}

/** Roughly what a character of a tick takes, and the least room between two, in px. */
const CHARACTER = 6.5;
const TICK_GAP = 5;

/** The ticks that fit under `width` px of bars, each under the bar holding its value. */
export function barTicks(
    bars: Bars,
    width: number,
    { format = grouped, ticks }: NumericFormat = {}
): BarTick[] {
    const { edges, perUnit } = bars;
    const count = barCount(bars);
    if (count === 0 || width <= 0) return [];
    const low = edges[0];
    const high = edges[count] - 1;

    const place = (value: number, label: string): BarTick & { half: number } => {
        const half = (label.length * CHARACTER) / 2;
        const middle = ((barOf(value, bars) + 0.5) / count) * width;
        return { label, half, x: Math.max(half, Math.min(width - half, middle)) };
    };
    const onAxis = (value: number) => {
        const step = value * perUnit;
        return step >= low && step <= high && Math.abs(step - Math.round(step)) < 1e-6;
    };
    /** Keep each tick that leaves the ones before it their room. */
    const fit = (wanted: [number, string][]) => {
        const kept: ReturnType<typeof place>[] = [];
        for (const tick of wanted.filter(([value]) => onAxis(value)).map((t) => place(...t))) {
            if (kept.every(({ x, half }) => Math.abs(x - tick.x) >= half + tick.half + TICK_GAP))
                kept.push(tick);
        }
        return kept;
    };
    const written = (values: number[]) =>
        values.map((value): [number, string] => [value, format(value)]);
    const done = (kept: ReturnType<typeof place>[]) =>
        kept.map(({ label, x }) => ({ label, x })).sort((a, b) => a.x - b.x);

    if (ticks) return done(fit(ticks));
    const widened = edges[count] - edges[count - 1] > edges[1] - edges[0];
    if (widened && high >= 10 * Math.max(low, 1)) {
        const decades = [1, 10, 100, 1000, 10_000, 100_000];
        return done(fit(written([0, ...decades, ...decades.map((d) => 5 * d)])));
    }
    // Evenly spaced, so all of a set or a sparser one, never one with a hole in it.
    let sparsest: [number, string][] = [];
    for (let wanted = 5; wanted > 0; wanted--) {
        const set = written(
            roundTicks(low / perUnit, high / perUnit, wanted).filter((value) => onAxis(value))
        );
        if (set.length === 0) continue;
        const kept = fit(set);
        if (kept.length === set.length) return done(kept);
        sparsest = set;
    }
    return done(fit(sparsest));
}
