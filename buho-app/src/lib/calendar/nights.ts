/**
 * The nights as the pages across modules draw them: one span each, from
 * falling asleep to getting up, on the clock of the day it ended on.
 *
 * Everything else on those pages is cut at midnight, which would leave every
 * night in two halves on two days. A night belongs whole to the morning it
 * ends in, and starts below zero when it began the evening before.
 *
 * Pure (no DB, no DOM).
 */

/** One night of one recorder. A nap is one too. */
export interface Night {
    /** The day it ended on, 'YYYY-MM-DD'. */
    date: string;
    /** Minutes from that day's midnight; negative for a night begun the evening before. */
    start: number;
    end: number;
    /** Minutes asleep, the times awake left out. 0 when only the time in bed is known. */
    slept: number;
}

/** The hours a chart of nights shows, in minutes from the morning's midnight. */
export interface NightRange {
    from: number;
    to: number;
}

const HOUR = 60;
/** The narrowest range: a sleeper as regular as clockwork still gets a scale. */
const MIN_HOURS = 10;
/** Nights left out at either end: one night out does not stretch the scale. */
const TRIM = 0.02;

/**
 * The hours that hold the nights, whole ones: from when all but the earliest
 * begin to when all but the latest end. Naps count for nothing here, so an
 * afternoon on the sofa does not squeeze a year of nights.
 */
export function nightRange(nights: Night[]): NightRange {
    const long = nights.filter((night) => night.end - night.start >= 3 * HOUR);
    if (long.length === 0) return { from: -2 * HOUR, to: 10 * HOUR };
    const sorted = (of: (night: Night) => number) => long.map(of).sort((a, b) => a - b);
    const starts = sorted((night) => night.start);
    const ends = sorted((night) => night.end);
    const skip = Math.floor(long.length * TRIM);
    let from = Math.floor(starts[skip] / HOUR);
    let to = Math.ceil(ends[ends.length - 1 - skip] / HOUR);
    for (let wider = 0; to - from < MIN_HOURS; wider++) {
        if (wider % 2) to++;
        else from--;
    }
    return { from: from * HOUR, to: to * HOUR };
}

/** Where a minute stands in the range, 0 at its first hour and 1 at its last, kept inside. */
export const nightShare = (minute: number, { from, to }: NightRange): number =>
    Math.min(1, Math.max(0, (minute - from) / (to - from)));

/** The hour `minutes` from a midnight falls on, as the clock says it: -60 is 23:00. */
export const nightHour = (minute: number): number => Math.floor((((minute / HOUR) % 24) + 24) % 24);

/** How many of the nights were under way at each of `steps` moments across the range. */
export function nightsUnderWay(nights: Night[], range: NightRange, steps: number): number[] {
    const counts = new Array<number>(steps).fill(0);
    const width = (range.to - range.from) / steps;
    for (const { start, end } of nights) {
        const first = Math.max(0, Math.ceil((start - range.from) / width - 0.5));
        const last = Math.min(steps - 1, Math.ceil((end - range.from) / width - 0.5) - 1);
        for (let step = first; step <= last; step++) counts[step]++;
    }
    return counts;
}

/** Minutes asleep each day, naps included, for the days with a night that says so. */
export function sleptByDay(nights: Night[]): Map<string, number> {
    const days = new Map<string, number>();
    for (const { date, slept } of nights) {
        if (slept > 0) days.set(date, (days.get(date) ?? 0) + slept);
    }
    return days;
}

/** Minutes asleep on an average day, null when no night says. */
export function meanSlept(nights: Night[]): number | null {
    const days = [...sleptByDay(nights).values()];
    return days.length === 0 ? null : days.reduce((sum, slept) => sum + slept, 0) / days.length;
}
