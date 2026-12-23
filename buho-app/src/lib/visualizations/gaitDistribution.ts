import {
    CADENCE_BANDS,
    SPEED_BANDS,
    STRIDE_BANDS,
    type CadenceBand,
} from '#lib/data/queries/stepsQueries.ts';
import type { NumericRange } from '#lib/types/filters.ts';

/**
 * One way of reading how steps were walked, and the axis it is drawn on.
 *
 * Readings are rounded to the finest value that means anything — a whole step
 * per minute, a tenth of a km/h, a centimetre — and each value gets a bar of its
 * own. Everything past that rounding counts in bars; `barsPerUnit` is what turns
 * them back into the unit, by a division that stays exact (46 / 10 is 4.6).
 */
export interface GaitAxis {
    /** The dimension it filters and colours by. */
    key: 'cadence' | 'speed' | 'stride';
    label: string;
    unit: string;
    barsPerUnit: number;
    /** The axis ends on multiples of this, in the unit, so its ticks stay round. */
    grain: number;
    /**
     * Where the axis stops, whatever the data does. Past this the readings are
     * arithmetic off short windows rather than gait, and letting them set the
     * axis squeezes walking — where all the weight is — into a corner.
     */
    max: number;
    /** The axis never stops short of this, which would hide the main mode. */
    floor: number;
    /** Starts at zero, rather than just under the lowest reading. */
    fromZero: boolean;
    bands: CadenceBand[];
    /** What to say of the weight that has no reading. */
    missing: string;
}

export const CADENCE_AXIS: GaitAxis = {
    key: 'cadence',
    label: 'Cadence',
    unit: 'spm',
    barsPerUnit: 1,
    grain: 20,
    max: 200,
    floor: 60,
    fromZero: true,
    bands: CADENCE_BANDS,
    missing: 'with no active time recorded, so no cadence.',
};

export const SPEED_AXIS: GaitAxis = {
    key: 'speed',
    label: 'Walking speed',
    unit: 'km/h',
    barsPerUnit: 10,
    grain: 1,
    max: 10,
    floor: 3,
    fromZero: false,
    bands: SPEED_BANDS,
    missing: 'in windows where no walking speed was measured.',
};

export const STRIDE_AXIS: GaitAxis = {
    key: 'stride',
    label: 'Step length',
    unit: 'cm',
    barsPerUnit: 1,
    grain: 10,
    max: 150,
    floor: 50,
    fromZero: false,
    bands: STRIDE_BANDS,
    missing: 'in windows where no step length was measured.',
};

/**
 * The shape of a distribution, one bar per rounded reading, nothing grouped
 * after that: bar 112 of a cadence is the packets that ran at 112 spm, not a
 * range standing in for them.
 *
 * Weight is the measure the explorer is currently on (steps or active minutes),
 * never a packet count. A packet's reading is only as reliable as the movement
 * behind it: 12 steps over 8 seconds can only land on a handful of ratios, and
 * counting packets would let that arithmetic speak as loudly as an hour's walk.
 */
export interface GaitDistribution {
    /** Every series' weight summed, by bar from 0: the silhouette they stack up to. */
    columns: Float64Array;
    /** One entry per input series, in the order given, over the same bars. */
    series: GaitSeriesShape[];
    /** First and last bar drawn. No weight sits below the first. */
    domain: [number, number];
    /** Largest stacked column, i.e. the y scale's upper bound. */
    peak: number;
    /** Weight carried by packets that have a reading at all (overflow included). */
    total: number;
    /**
     * Weight past the axis. Accounting rather than display — the columns are
     * meant to sum to `total` minus this, and nothing else guarantees it.
     */
    overflow: number;
    /** Weight from packets that have no reading. */
    unknown: number;
    bands: GaitBandShare[];
}

/**
 * One counter's worth of movement. A cadence has two: the walking and running
 * counters are read apart because a window holding both has two paces, and the
 * average of them describes neither.
 */
export interface GaitSeries {
    key: string;
    label: string;
    /** In the axis's unit; NaN where there is no reading. */
    values: Float64Array;
    weights: Float64Array;
}

export interface GaitSeriesShape {
    key: string;
    label: string;
    columns: Float64Array;
    total: number;
}

export interface GaitBandShare {
    label: string;
    /** First bar of the band. */
    min: number;
    /** First bar past it; Infinity on the open-ended top band. */
    max: number;
    value: number;
}

/**
 * A packet writing 200 steps against one second of active time reports 12,000
 * steps/min. Those exist, and they are arithmetic rather than gait; the working
 * histogram stops at this many bars instead of sizing itself for them.
 */
const HISTOGRAM_MAX = 1000;

/**
 * The bar a raw reading falls on: what every column, band and selection is
 * expressed in. NaN when there is no reading.
 */
export function barOf(value: number | null | undefined, axis: GaitAxis): number {
    if (value == null || !Number.isFinite(value)) return NaN;
    return Math.round(value * axis.barsPerUnit);
}

/**
 * Whether a reading falls in a selection. Half-open on the upper bound, so two
 * adjacent bands never both claim the same reading.
 */
export function inGaitSelection(
    value: number | null | undefined,
    { min, max }: NumericRange,
    axis: GaitAxis
): boolean {
    const bar = barOf(value, axis);
    // No reading, so no selection can contain it.
    if (Number.isNaN(bar)) return false;
    if (min !== null && bar < barOf(min, axis)) return false;
    if (max !== null && bar >= barOf(max, axis)) return false;
    return true;
}

/**
 * A brush selection, as whole bars: `from` is the first one it holds, `to` the
 * first one past it — the same half-open convention as the bands.
 */
export interface GaitSpan {
    from: number;
    to: number;
}

/**
 * The span holding every bar between two bar indices, both included.
 *
 * Order does not matter, which is what lets a handle be dragged past the other
 * side: the caller passes the drag's fixed anchor and the pointer's bar, and the
 * anchor stays inside the result whichever side it ends up on. Deriving the
 * anchor from the previous span instead lets it drift a bar on every clamp.
 */
export function spanFromBars(a: number, b: number, domain: [number, number]): GaitSpan {
    const lo = Math.max(domain[0], Math.min(a, b));
    const hi = Math.min(domain[1], Math.max(a, b));
    return { from: lo, to: hi + 1 };
}

/** Slide a span to start at `from`, keeping its width and staying on the axis. */
export function shiftSpan(span: GaitSpan, from: number, domain: [number, number]): GaitSpan {
    const width = span.to - span.from;
    const start = Math.round(Math.max(domain[0], Math.min(from, domain[1] + 1 - width)));
    return { from: start, to: start + width };
}

/**
 * Lay out one distribution per series, all sharing an axis so they can be read
 * against each other and stacked into the total.
 */
export function buildGaitDistribution(series: GaitSeries[], axis: GaitAxis): GaitDistribution {
    const perSeries = series.map((s) => ({ series: s, ...histogram(s, axis) }));

    const combined = new Float64Array(HISTOGRAM_MAX + 1);
    let total = 0;
    let unknown = 0;
    for (const s of perSeries) {
        for (let bar = 0; bar < combined.length; bar++) combined[bar] += s.counts[bar];
        total += s.total;
        unknown += s.unknown;
    }

    const domain = domainOf(combined, axis);
    const end = domain[1] + 1;
    const columns = combined.slice(0, end);

    let overflow = 0;
    for (let bar = end; bar < combined.length; bar++) overflow += combined[bar];

    let peak = 0;
    for (let i = 0; i < columns.length; i++) if (columns[i] > peak) peak = columns[i];

    return {
        columns,
        series: perSeries.map((s) => ({
            key: s.series.key,
            label: s.series.label,
            columns: s.counts.slice(0, end),
            total: s.total,
        })),
        domain,
        peak,
        total,
        overflow,
        unknown,
        bands: bandShares(combined, axis),
    };
}

/** One series' weight per bar, before any axis is chosen. */
function histogram(
    series: GaitSeries,
    axis: GaitAxis
): {
    counts: Float64Array;
    total: number;
    unknown: number;
} {
    const counts = new Float64Array(HISTOGRAM_MAX + 1);
    const n = Math.min(series.values.length, series.weights.length);
    let total = 0;
    let unknown = 0;

    for (let i = 0; i < n; i++) {
        const w = series.weights[i];
        if (!(w > 0)) continue;
        const bar = barOf(series.values[i], axis);
        if (Number.isNaN(bar)) {
            unknown += w;
            continue;
        }
        total += w;
        counts[bar >= HISTOGRAM_MAX ? HISTOGRAM_MAX : Math.max(0, bar)] += w;
    }

    return { counts, total, unknown };
}

/**
 * The bars the axis runs over: past the highest reading, but never past the
 * axis's `max`.
 *
 * What falls beyond is counted in `overflow` rather than folded into the last
 * column, which would put a bar where no bar belongs. It stays reachable: a
 * brush taken to the right edge selects open-ended.
 */
function domainOf(counts: Float64Array, axis: GaitAxis): [number, number] {
    const grain = axis.grain * axis.barsPerUnit;
    const max = axis.max * axis.barsPerUnit;
    const floor = axis.floor * axis.barsPerUnit;

    let highest = max;
    while (highest >= 0 && counts[highest] <= 0) highest--;
    if (highest < 0) return [0, floor * 2];
    const top = Math.max(floor, Math.min(max, Math.ceil((highest + 1) / grain) * grain));
    if (axis.fromZero) return [0, top];

    const lowest = counts.findIndex((weight) => weight > 0);
    return [Math.min(Math.floor(lowest / grain) * grain, top - grain), top];
}

/**
 * The weight inside each band, summed over bars on the band's own bounds — the
 * same arithmetic the cross-filter runs, so a band's share and what selecting
 * it keeps can never disagree.
 */
function bandShares(counts: Float64Array, axis: GaitAxis): GaitBandShare[] {
    return axis.bands.map((band) => {
        const min = Math.round(band.min * axis.barsPerUnit);
        const max = Number.isFinite(band.max) ? Math.round(band.max * axis.barsPerUnit) : Infinity;
        let value = 0;
        for (let bar = min; bar < Math.min(counts.length, max); bar++) value += counts[bar];
        return { label: band.label, min, max, value };
    });
}
