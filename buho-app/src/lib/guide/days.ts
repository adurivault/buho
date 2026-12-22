import type { DayAmount } from '#lib/data/queries/common.ts';

/**
 * The day a guide opens on: a full one, but not the record. The busiest day of
 * a history is usually a one-off (a flight, a party); one near the top of the
 * ordinary ones reads better and still has plenty to show.
 */
export function focusDay(days: DayAmount[]): string | null {
    const filled = days.filter((day) => day.value > 0);
    const pool = filled.length > 0 ? filled : days;
    if (pool.length === 0) return null;
    const ranked = [...pool].sort((a, b) => a.value - b.value || (a.date < b.date ? -1 : 1));
    return ranked[Math.round(0.85 * (ranked.length - 1))].date;
}

/**
 * The longest run of days missing between two that are there, and the day it
 * follows. Null when every day is there.
 */
export function longestGap(days: DayAmount[]): { days: number; after: string } | null {
    let longest: { days: number; after: string } | null = null;
    for (let i = 1; i < days.length; i++) {
        const missing = (Date.parse(days[i].date) - Date.parse(days[i - 1].date)) / 86_400_000 - 1;
        if (missing > (longest?.days ?? 0)) longest = { days: missing, after: days[i - 1].date };
    }
    return longest;
}

/** The day with the most of it, the first of them on a tie. */
export function busiestDay(days: DayAmount[]): DayAmount | null {
    let best: DayAmount | null = null;
    for (const day of days) if (!best || day.value > best.value) best = day;
    return best;
}
