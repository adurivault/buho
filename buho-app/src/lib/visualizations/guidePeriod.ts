import type { DateRange } from '#lib/data/queries/common.ts';

/**
 * The period a guide reads: the histogram at its top, and the window picked on
 * it. Dates are `YYYY-MM-DD` throughout, both ends of a range counted.
 */

/** One day of the export, and how much of the guide's data it holds. */
export interface DayAmount {
    date: string;
    value: number;
}

export type PeriodUnit = 'day' | 'week' | 'month';

/** One bar: a day, a week from Monday, or a calendar month. */
export interface PeriodBin {
    start: string;
    end: string;
    value: number;
}

export interface PeriodTick {
    /** The bar the tick stands before. */
    bin: number;
    label: string;
}

const DAY_MS = 86_400_000;
const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Few enough days are drawn one by one, a year or two by week, more by month. */
export function periodUnit(first: string, last: string): PeriodUnit {
    const days = (toMs(last) - toMs(first)) / DAY_MS + 1;
    if (days <= 92) return 'day';
    return days <= 800 ? 'week' : 'month';
}

/** The first day after the bar that holds `ms`. */
function nextBin(ms: number, unit: PeriodUnit): number {
    if (unit === 'day') return ms + DAY_MS;
    const day = new Date(ms);
    if (unit === 'week') return ms + (7 - ((day.getUTCDay() + 6) % 7)) * DAY_MS;
    return Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1);
}

/**
 * The bars from the first day to the last, the empty ones included, so a hole
 * in the export shows as one. `days` is in order; the outer bars are cut to it.
 */
export function periodBins(days: DayAmount[]): PeriodBin[] {
    if (days.length === 0) return [];
    const first = days[0].date;
    const last = days[days.length - 1].date;
    const unit = periodUnit(first, last);
    const bins: PeriodBin[] = [];
    let read = 0;
    for (let ms = toMs(first); ms <= toMs(last);) {
        const next = nextBin(ms, unit);
        const end = toDate(Math.min(next - DAY_MS, toMs(last)));
        let value = 0;
        while (read < days.length && days[read].date <= end) value += days[read++].value;
        bins.push({ start: toDate(ms), end, value });
        ms = next;
    }
    return bins;
}

/** The bars a range covers, first and last; every bar without a range. */
export function rangeToBins(bins: PeriodBin[], range: DateRange | undefined): [number, number] {
    const last = Math.max(0, bins.length - 1);
    if (!range?.startDate || !range.endDate) return [0, last];
    const { startDate, endDate } = range;
    const from = bins.findIndex((bin) => bin.end >= startDate);
    const to = bins.findLastIndex((bin) => bin.start <= endDate);
    return from === -1 || to < from ? [0, last] : [from, to];
}

/** The range of those bars, or undefined when they are all of them: no window at all. */
export function binsToRange(bins: PeriodBin[], from: number, to: number): DateRange | undefined {
    if (bins.length === 0 || (from <= 0 && to >= bins.length - 1)) return undefined;
    return { startDate: bins[from].start, endDate: bins[to].end };
}

/** The entries whose day is in the range, all of them without one. */
export function daysWithin<T>(
    days: T[],
    range: DateRange | undefined,
    dateOf: (day: T) => string
): T[] {
    if (!range?.startDate || !range.endDate) return days;
    const { startDate, endDate } = range;
    return days.filter((day) => dateOf(day) >= startDate && dateOf(day) <= endDate);
}

/** Where the years begin, or the months on a short export, eight labels at most. */
export function periodTicks(bins: PeriodBin[], limit = 8): PeriodTick[] {
    if (bins.length === 0) return [];
    const span = toMs(bins[bins.length - 1].end) - toMs(bins[0].start);
    const byYear = span > 800 * DAY_MS;
    const length = byYear ? 4 : 7;
    const ticks: PeriodTick[] = [];
    bins.forEach((bin, index) => {
        // A week belongs to the month it ends in, so the 1st is always inside its bar.
        if (index === 0 || bin.end.slice(0, length) === bins[index - 1].end.slice(0, length)) {
            return;
        }
        const label = byYear
            ? bin.end.slice(0, 4)
            : new Date(toMs(bin.end)).toLocaleDateString(undefined, {
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
              });
        ticks.push({ bin: index, label });
    });
    const every = Math.ceil(ticks.length / limit);
    return ticks.filter((_, index) => index % every === 0);
}
