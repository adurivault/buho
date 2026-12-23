import type { DateRange } from '#lib/data/queries/common.ts';
import {
    getDayViewings,
    getRuns,
    getSeriesDays,
    getViewingPoints,
    getWatchingDays,
    getWatchingPlaces,
    getWatchingSummary,
    type DayViewing,
} from '#lib/data/queries/watchingGuideQueries.ts';
import type { AnyGuide, Guide } from '#lib/guide/guide.svelte.ts';
import type { Reading } from '#lib/stores/reading.svelte.ts';
import type { WatchingSource } from '#lib/types/watching.ts';
import { longestViewing } from '#lib/visualizations/watchingGuide.ts';

/**
 * What the guides of the services have in common: the figures any history of
 * viewings gives, and the viewing picked on its day.
 */

/** The figures every guide reads. Its service's viewings only. */
export const readViewings = (source: WatchingSource, range: DateRange | undefined) => ({
    summary: getWatchingSummary(source, range),
    history: getWatchingDays(source),
    places: getWatchingPlaces(source, range),
    runs: getRuns(source, range),
    series: getSeriesDays(source, range),
    points: getViewingPoints(source, range),
});

export type ViewingsGuide = Pick<Guide<ReturnType<typeof readViewings>>, keyof Guide>;

/** The viewings of the day on screen, and the one whose row is shown at the top. */
export class PickedViewing {
    readonly #guide: AnyGuide;
    readonly #viewings: Reading<DayViewing[]>;

    #picked = $state.raw<{ day: string | null; index: number } | null>(null);

    constructor(guide: AnyGuide, source: WatchingSource) {
        this.#guide = guide;
        this.#viewings = guide.ofDay((date) => getDayViewings(source, date));
    }

    readonly viewings = $derived.by(() => this.#viewings.value);

    /** The viewing picked, or the one the day opens on; -1 without any. */
    readonly index = $derived.by(() =>
        this.#picked !== null && this.#picked.day === this.#guide.day
            ? this.#picked.index
            : longestViewing(this.viewings)
    );

    readonly row = $derived.by((): DayViewing | null => this.viewings[this.index] ?? null);

    pick(index: number): void {
        this.#picked = { day: this.#guide.day, index };
    }
}
