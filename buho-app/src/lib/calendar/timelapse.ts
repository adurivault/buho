/**
 * The timelapse: the whole history from its first day to its last, and the
 * figures that go with each day — kilometres travelled, active conversations,
 * artists played — each counted over the days just before it, or since the
 * start.
 *
 * Every figure of every day is worked out once, when the rows or the window
 * change; playing them back is only reading along the arrays.
 *
 * Pure (no DB, no DOM): `getTimelapseRows` fills the rows, `Timelapse.svelte`
 * plays the result.
 */
import type { ModuleId } from '#lib/data/modules.ts';
import type { DayAmount } from '#lib/data/queries/common.ts';
import type { Measure } from '#lib/data/sql/measure.ts';
import { DAY_MS, dayMs, daysBetween, formatMonth, isoDay } from '#lib/utils/dates.ts';
import { formatDuration, formatHoursMinutes } from '#lib/utils/duration.ts';
import { formatKm, plural } from '#lib/utils/format.ts';
import { layOnYear, SILENCE_IS_ZERO, type Coverage } from './days';
import type { Night } from './nights';
import { SINCE_START, type DayNames, type DayTallies } from './tally';

// ---------------------------------------------------------------------------
// The indicators
// ---------------------------------------------------------------------------

export type IndicatorId =
    | 'km'
    | 'cities'
    | 'listened'
    | 'artists'
    | 'watched'
    | 'shows'
    | 'conversations'
    | 'messages'
    | 'searches'
    | 'videos'
    | 'photos'
    | 'stepsADay'
    | 'steps'
    | 'restingRate'
    | 'sleepANight'
    | 'slept';

export interface Indicator {
    id: IndicatorId;
    module: ModuleId;
    /**
     * What the window makes of its days: their sum, their mean over the days
     * that were recorded, or how many different names they hold between them.
     */
    kind: 'sum' | 'mean' | 'distinct';
    /**
     * How its curve stands in the lane: from zero to its highest point; the
     * same on a square root, where one long trip would flatten every other
     * month; or from its lowest point to its highest, for a rate that never
     * comes near zero.
     */
    scale: 'linear' | 'sqrt' | 'range';
}

/**
 * Every indicator, in the order the calendar lists the modules
 * (`CALENDAR_ORDER`). A module's first one is the curve its lane opens on.
 */
export const INDICATORS: readonly Indicator[] = [
    { id: 'km', module: 'positions', kind: 'sum', scale: 'sqrt' },
    { id: 'cities', module: 'positions', kind: 'distinct', scale: 'linear' },
    { id: 'listened', module: 'listening', kind: 'sum', scale: 'linear' },
    { id: 'artists', module: 'listening', kind: 'distinct', scale: 'linear' },
    { id: 'watched', module: 'watching', kind: 'sum', scale: 'linear' },
    { id: 'shows', module: 'watching', kind: 'distinct', scale: 'linear' },
    { id: 'conversations', module: 'messages', kind: 'distinct', scale: 'linear' },
    { id: 'messages', module: 'messages', kind: 'sum', scale: 'linear' },
    { id: 'searches', module: 'activity', kind: 'sum', scale: 'linear' },
    { id: 'videos', module: 'activity', kind: 'sum', scale: 'linear' },
    { id: 'photos', module: 'photos', kind: 'sum', scale: 'linear' },
    { id: 'stepsADay', module: 'steps', kind: 'mean', scale: 'linear' },
    { id: 'steps', module: 'steps', kind: 'sum', scale: 'linear' },
    { id: 'restingRate', module: 'health', kind: 'mean', scale: 'range' },
    { id: 'sleepANight', module: 'health', kind: 'mean', scale: 'range' },
    { id: 'slept', module: 'health', kind: 'sum', scale: 'linear' },
];

// ---------------------------------------------------------------------------
// The window and the speed
// ---------------------------------------------------------------------------

/** How many days each figure is counted over, the day shown included. */
export const TIMELAPSE_WINDOWS = [7, 30, 90, 365, SINCE_START] as const;
export type TimelapseWindow = (typeof TIMELAPSE_WINDOWS)[number];

/** A month: long enough for a conversation to show as active, short enough to move. */
export const DEFAULT_WINDOW: TimelapseWindow = 30;

const WINDOW_LABELS: Record<TimelapseWindow, string> = {
    7: '7 days',
    30: '30 days',
    90: '90 days',
    365: '1 year',
    [SINCE_START]: 'Since the start',
};
export const windowLabel = (window: TimelapseWindow): string => WINDOW_LABELS[window];

/** The speeds, in days of history a second. */
export const TIMELAPSE_SPEEDS = [7, 30, 91, 365] as const;
export type TimelapseSpeed = (typeof TIMELAPSE_SPEEDS)[number];
export const DEFAULT_SPEED: TimelapseSpeed = 30;

const SPEED_LABELS: Record<TimelapseSpeed, string> = {
    7: '1 week/s',
    30: '1 month/s',
    91: '3 months/s',
    365: '1 year/s',
};
export const speedLabel = (speed: TimelapseSpeed): string => SPEED_LABELS[speed];

// ---------------------------------------------------------------------------
// The rows
// ---------------------------------------------------------------------------

/** What is counted name by name. */
export type TallyId =
    /** The town each day began in. */
    | 'cities'
    /** Minutes, or plays, of each artist. */
    | 'artists'
    /** Minutes of each series and film. */
    | 'shows'
    /** Messages of each conversation. */
    | 'conversations'
    /** Searches each word is in. */
    | 'words'
    /** Kilometres by means of travel. */
    | 'travel'
    /** Average heart rate of each hour of the day. */
    | 'heart';

/** What `getTimelapseRows` reads: nothing for a module that is not loaded. */
export interface TimelapseRows {
    /** Each module's first and last day. */
    coverage: Partial<Record<ModuleId, Coverage>>;
    /** The indicators counted from a figure a day. */
    amounts: Partial<Record<IndicatorId, DayAmount[]>>;
    tallies: Partial<Record<TallyId, DayTallies>>;
    /** Messages the reader sent, beside `tallies.conversations`: a figure a row. */
    sent?: ArrayLike<number>;
    /** What each hour of the day held, for the modules that add up: of health, the sleep. */
    hours: Partial<Record<ModuleId, DayTallies>>;
    /** Every night, in the order they ended. */
    nights?: Night[];
}

/** The names a `distinct` indicator counts. */
const NAMES_OF: Partial<Record<IndicatorId, TallyId>> = {
    cities: 'cities',
    artists: 'artists',
    shows: 'shows',
    conversations: 'conversations',
};

// ---------------------------------------------------------------------------
// The figures
// ---------------------------------------------------------------------------

/** One indicator on every day of the history. */
export interface IndicatorSeries extends Indicator {
    /**
     * Its figure on each day, over the window that ends there. Null where
     * nothing is known: outside the days its module covers, and wherever a
     * recorder was off for the whole window (see `SILENCE_IS_ZERO`).
     */
    values: (number | null)[];
    /** Its lowest and highest figure. */
    low: number;
    top: number;
}

export interface TimelapseData {
    /** The first day of the history, 'YYYY-MM-DD'. */
    first: string;
    /** Days from the first to the last, both counted. */
    count: number;
    window: TimelapseWindow;
    coverage: Partial<Record<ModuleId, Coverage>>;
    /** The indicators with anything to show, in {@link INDICATORS} order. */
    series: IndicatorSeries[];
}

/** The day at `index`, 'YYYY-MM-DD'. */
export const dayAt = (data: Pick<TimelapseData, 'first'>, index: number): string =>
    isoDay(dayMs(data.first) + index * DAY_MS);

/** The first day the figures at `index` count: never before the history's own. */
export function windowStart(data: TimelapseData, index: number): string {
    if (data.window === SINCE_START) return data.first;
    return dayAt(data, Math.max(0, index - data.window + 1));
}

/**
 * How many recorded days an average takes: half the window's, up to two weeks.
 * One long walk on the first day is not a habit.
 */
const meanMinDays = (window: TimelapseWindow): number =>
    window === SINCE_START ? 14 : Math.min(14, Math.ceil(window / 2));

/**
 * Sums or averages the days of the window that ends on each day. A day with
 * nothing recorded (null) weighs on neither; a window without a single
 * recorded day has no figure, nor does an average of too few.
 */
export function rollingAmounts(
    days: (number | null)[],
    window: TimelapseWindow,
    kind: 'sum' | 'mean'
): (number | null)[] {
    let sum = 0;
    let recorded = 0;
    return days.map((value, i) => {
        if (value !== null) {
            sum += value;
            recorded++;
        }
        const left = window === SINCE_START ? null : (days[i - window] ?? null);
        if (left !== null) {
            sum -= left;
            recorded--;
        }
        if (recorded === 0) {
            // Back to a true zero, so what rounding left behind does not pile up.
            sum = 0;
            return null;
        }
        const total = Math.max(0, sum);
        if (kind === 'sum') return total;
        return recorded < meanMinDays(window) ? null : total / recorded;
    });
}

/**
 * How many different names the window that ends on each day holds. Null for a
 * window without any.
 *
 * @param firstMs the first day's midnight: `names.day` counts from 1970.
 */
export function rollingNames(
    names: DayNames,
    firstMs: number,
    count: number,
    window: TimelapseWindow
): (number | null)[] {
    const offset = Math.round(firstMs / DAY_MS);
    const total = names.day.length;
    /** How many days of the window hold each name. */
    const held = new Map<number, number>();
    const figures: (number | null)[] = [];
    let entering = 0;
    let leaving = 0;
    for (let i = 0; i < count; i++) {
        while (entering < total && names.day[entering] - offset <= i) {
            const name = names.name[entering++];
            held.set(name, (held.get(name) ?? 0) + 1);
        }
        while (
            window !== SINCE_START &&
            leaving < entering &&
            names.day[leaving] - offset <= i - window
        ) {
            const name = names.name[leaving++];
            const days = held.get(name)! - 1;
            if (days === 0) held.delete(name);
            else held.set(name, days);
        }
        figures.push(held.size === 0 ? null : held.size);
    }
    return figures;
}

/** The first day any module holds, which the history counts from. */
export const firstDay = ({ coverage }: Pick<TimelapseRows, 'coverage'>): string | null =>
    Object.values(coverage)
        .map((span) => span.first)
        .sort()[0] ?? null;

/**
 * Every indicator on every day, over `window`. Null when nothing is loaded, or
 * nothing loaded has a day.
 */
export function buildTimelapse(rows: TimelapseRows, window: TimelapseWindow): TimelapseData | null {
    const spans = Object.values(rows.coverage);
    const first = firstDay(rows);
    if (first === null) return null;
    const last = spans.reduce((max, span) => (span.last > max ? span.last : max), spans[0].last);
    const count = daysBetween(first, last);
    const firstMs = dayMs(first);
    const days = Array.from({ length: count }, (_, i) => isoDay(firstMs + i * DAY_MS));

    const series: IndicatorSeries[] = [];
    for (const indicator of INDICATORS) {
        const span = rows.coverage[indicator.module];
        if (!span) continue;
        const silenceIsZero = SILENCE_IS_ZERO[indicator.module];

        let figures: (number | null)[];
        if (indicator.kind === 'distinct') {
            const names = rows.tallies[NAMES_OF[indicator.id]!];
            if (!names || names.day.length === 0) continue;
            figures = rollingNames(names, firstMs, count, window);
            if (silenceIsZero) figures = figures.map((value) => value ?? 0);
        } else {
            const amounts = rows.amounts[indicator.id];
            if (!amounts || amounts.length === 0) continue;
            figures = rollingAmounts(
                layOnYear(days, amounts, span, silenceIsZero),
                window,
                indicator.kind
            );
        }

        // A window that starts inside the export and ends past it would show
        // the figure fall to nothing, which is the export ending, not the habit.
        const values = figures.map((value, i) =>
            days[i] >= span.first && days[i] <= span.last ? value : null
        );
        let low = Infinity;
        let top = -Infinity;
        for (const value of values) {
            if (value === null) continue;
            low = Math.min(low, value);
            top = Math.max(top, value);
        }
        if (top <= 0) continue;
        series.push({ ...indicator, values, low, top });
    }

    return { first, count, window, coverage: rows.coverage, series };
}

/** Where the playhead's figure stands between one day's and the next's: a total ticking over. */
export function figureBetween(series: IndicatorSeries, at: number): number | null {
    const index = Math.floor(at);
    const here = figureAt(series, index, SINCE_START);
    const next = series.values[index + 1] ?? here;
    if (here === null || next === null) return here;
    return here + (next - here) * (at - index);
}

/**
 * The figure to print at `index`. Counted since the start, it stays on screen
 * once its export has ended: the total so far is still the total so far.
 */
export function figureAt(
    series: IndicatorSeries,
    index: number,
    window: TimelapseWindow
): number | null {
    const value = series.values[index] ?? null;
    if (value !== null || window !== SINCE_START) return value;
    return series.values.findLast((v, i) => i <= index && v !== null) ?? null;
}

/** Where a `range` curve's lowest point stands in its lane, so it still shows. */
const RANGE_FLOOR = 0.15;

/** How tall `value` stands in its lane, 0–1. */
export function heightOf(series: IndicatorSeries, value: number, window: TimelapseWindow): number {
    const { low, top, scale } = series;
    if (scale === 'range') {
        return top > low
            ? RANGE_FLOOR + (1 - RANGE_FLOOR) * ((value - low) / (top - low))
            : (1 + RANGE_FLOOR) / 2;
    }
    const share = value / top;
    // A running total has no outlier to tame: it only climbs.
    return scale === 'sqrt' && window !== SINCE_START ? Math.sqrt(share) : share;
}

/** Each 1st of January inside the history, as a share of its length. */
export function yearTicks(
    data: Pick<TimelapseData, 'first' | 'count'>
): { year: number; share: number }[] {
    const firstMs = dayMs(data.first);
    const lastMs = firstMs + (data.count - 1) * DAY_MS;
    const ticks: { year: number; share: number }[] = [];
    for (let year = Number(data.first.slice(0, 4)); ; year++) {
        const at = Date.UTC(year, 0, 1);
        if (at > lastMs) return ticks;
        if (at >= firstMs) ticks.push({ year, share: (at - firstMs) / DAY_MS / data.count });
    }
}

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

/** An indicator's figure, with its unit where its name does not give it. */
export function indicatorText(id: IndicatorId, value: number | null, measure: Measure): string {
    if (value === null) return '—';
    switch (id) {
        case 'km':
            return formatKm(value);
        case 'listened':
            return measure === 'plays' ? Math.round(value).toLocaleString() : formatDuration(value);
        case 'watched':
            return formatDuration(value);
        case 'restingRate':
            return `${Math.round(value).toLocaleString()} bpm`;
        case 'sleepANight':
            return formatHoursMinutes(value * 60);
        case 'slept':
            return formatDuration(value);
        default:
            return Math.round(value).toLocaleString();
    }
}

/** What an indicator counts, as it reads after its figure: "12 — active conversations". */
export function indicatorName(
    id: IndicatorId,
    value: number | null,
    { measure, window }: { measure: Measure; window: TimelapseWindow }
): string {
    const count = value === null ? null : Math.round(value);
    switch (id) {
        case 'km':
            return 'travelled';
        case 'cities':
            return plural(count, 'city stayed in', 'cities stayed in');
        case 'listened':
            return measure === 'plays' ? plural(count, 'play') : 'listened';
        case 'artists':
            return plural(count, 'artist');
        case 'watched':
            return 'watched';
        case 'shows':
            return plural(count, 'title');
        case 'conversations':
            return window === SINCE_START
                ? plural(count, 'conversation')
                : plural(count, 'active conversation');
        case 'messages':
            return plural(count, 'message');
        case 'searches':
            return plural(count, 'search', 'searches');
        case 'videos':
            return plural(count, 'video watched', 'videos watched');
        case 'photos':
            return plural(count, 'photo');
        case 'stepsADay':
            return 'steps a day';
        case 'steps':
            return plural(count, 'step');
        case 'restingRate':
            return 'at rest';
        case 'sleepANight':
            return 'asleep a night';
        case 'slept':
            return 'asleep';
    }
}

/** How an indicator is counted, for its tooltip. */
export const INDICATOR_NOTES: Record<IndicatorId, string> = {
    km: 'Kilometres travelled; the curve is on a square-root scale, except since the start',
    cities: 'Different towns you were in at 04:00',
    listened: 'What you listened to, added up',
    artists: 'Different artists played at least once',
    watched: 'Series and films, their time added up',
    shows: 'Different series and films, a series counted once however many its episodes',
    conversations: 'Conversations with at least one message, sent or received',
    messages: 'Messages sent and received',
    searches: 'Google searches, images and videos included',
    videos: 'YouTube videos watched, ads left out',
    photos: 'Photos and videos taken',
    stepsADay: 'Average over the days with steps recorded',
    steps: 'Steps, added up',
    restingRate:
        'Each day’s calmest quarter-hour, averaged; the curve runs from its lowest to its highest',
    sleepANight:
        'Time asleep, averaged over the nights recorded; the curve runs from its lowest to its highest',
    slept: 'Time asleep, added up',
};

/** Why a module shows no figure on `day`: its export has not started, or has ended. */
export function outsideNote(coverage: Coverage | undefined, day: string): string | null {
    if (!coverage) return null;
    if (day < coverage.first) return `Starts ${formatMonth(coverage.first)}`;
    if (day > coverage.last) return `Ends ${formatMonth(coverage.last)}`;
    return null;
}
