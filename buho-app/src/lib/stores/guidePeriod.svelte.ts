import type { DateRange } from '#lib/data/queries/common.ts';
import { daysWithin } from '#lib/visualizations/guidePeriod.ts';

/**
 * The window one guide reads its export through, picked at its top. One per
 * guide on screen, in memory only, and back to the whole export with each new
 * import: `range` is undefined until a reader narrows it.
 */
export class GuidePeriod {
    range = $state.raw<DateRange | undefined>(undefined);

    /** What tells one window from another, for the effects that read again on a change. */
    get key(): string {
        return this.range ? `${this.range.startDate}|${this.range.endDate}` : 'all';
    }

    /** What the window is called in a sentence: "over …". */
    get label(): string {
        return this.range ? 'the period picked above' : 'the whole export';
    }

    set = (range: DateRange | undefined): void => {
        this.range = range;
    };

    clear(): void {
        this.range = undefined;
    }

    /** The days inside the window. */
    within<T extends { date: string }>(days: T[]): T[] {
        return daysWithin(days, this.range, (day) => day.date);
    }
}
