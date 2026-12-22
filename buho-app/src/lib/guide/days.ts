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

/** The day with the most of it, the first of them on a tie. */
export function busiestDay(days: DayAmount[]): DayAmount | null {
    let best: DayAmount | null = null;
    for (const day of days) if (!best || day.value > best.value) best = day;
    return best;
}
