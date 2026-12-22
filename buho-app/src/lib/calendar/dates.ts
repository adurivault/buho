/** Days as the calendar steps through them: 'YYYY-MM-DD' strings, within their year. */
import { DAY_MS, dayMs, isoDay, shiftDay } from '#lib/utils/dates.ts';

/** The same month and day in `year`; the 29th of February falls back to the 28th. */
export function sameDayIn(day: string, year: number): string {
    const month = Number(day.slice(5, 7)) - 1;
    const date = Number(day.slice(8, 10));
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return isoDay(Date.UTC(year, month, Math.min(date, last)));
}

/** Position of `day` within its year, 0 for the 1st of January. */
export function dayOfYear(day: string): number {
    return Math.round((dayMs(day) - Date.UTC(Number(day.slice(0, 4)), 0, 1)) / DAY_MS);
}

/** Day of the week, Monday first: 0 for a Monday, 6 for a Sunday. */
export function weekdayFromMonday(day: string): number {
    return (new Date(dayMs(day)).getUTCDay() + 6) % 7;
}

/** The span of days a year recorded anything in. */
export interface DaySpan {
    firstDay: string | null;
    lastDay: string | null;
}

/**
 * The day to open in `year` when switching to it from `current`: the same date
 * if the year recorded anything around it, the year's last recorded day
 * otherwise — never a stretch of the year that holds nothing.
 */
export function dayInYear(current: string | null, year: number, span: DaySpan): string | null {
    if (!span.firstDay || !span.lastDay) return null;
    if (current) {
        const same = sameDayIn(current, year);
        if (same >= span.firstDay && same <= span.lastDay) return same;
    }
    return span.lastDay;
}

/** `day` moved by `delta`, or null where that leaves `[first, last]`. */
export function stepDay(day: string, delta: number, first: string, last: string): string | null {
    const next = shiftDay(day, delta);
    return next < first || next > last ? null : next;
}

/** "’25" — a year as its button says it. */
export function yearLabel(year: number): string {
    return `’${String(year).slice(-2)}`;
}
