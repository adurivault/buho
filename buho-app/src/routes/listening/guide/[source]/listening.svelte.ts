import type { DateRange } from '#lib/data/queries/common.ts';
import {
    getDayPlays,
    getDiscoveryCohorts,
    getListeningDays,
    getListeningSummary,
    getPlayPoints,
    type DayPlay,
} from '#lib/data/queries/listeningGuideQueries.ts';
import type { AnyGuide, Guide } from '#lib/guide/guide.svelte.ts';
import { Reading } from '#lib/stores/reading.svelte.ts';
import type { PlaySource } from '#lib/types/play.ts';
import { longestPlay } from '#lib/visualizations/listeningGuide.ts';

/**
 * What the guides of the three services have in common: the figures any history
 * of plays gives, and the play picked on its day. Each service's own fields are
 * read by its guide.
 */

/** The figures every guide reads, on top of its own. Its service's plays only. */
export const readPlays = (source: PlaySource, range: DateRange | undefined) => ({
    summary: getListeningSummary(source, range),
    history: getListeningDays(source, 'plays'),
    points: getPlayPoints(source, range),
    cohorts: getDiscoveryCohorts(source, range),
});

export type PlaysGuide = Pick<Guide<ReturnType<typeof readPlays>>, keyof Guide>;

/** The plays of the day on screen, and the one whose row is shown at the top. */
export class PickedPlay<Row> {
    readonly #guide: AnyGuide;
    readonly #plays: Reading<DayPlay[]>;
    readonly #row: Reading<Row | null>;

    /** By its place in the day: timestamps repeat within a second. */
    #picked = $state.raw<{ day: string | null; index: number } | null>(null);

    constructor(
        guide: AnyGuide,
        source: PlaySource,
        readRow: (playedAt: string) => Promise<Row | null>
    ) {
        this.#guide = guide;
        this.#plays = guide.ofDay((date) => getDayPlays(source, date));
        this.#row = new Reading<Row | null>({
            empty: null,
            wanted: () => this.#playedAt,
            read: () => readRow(this.#playedAt!),
        });
    }

    readonly plays = $derived.by(() => this.#plays.value);

    /** The play picked, or the one the day opens on; -1 without any. */
    readonly index = $derived.by(() =>
        this.#picked !== null && this.#picked.day === this.#guide.day
            ? this.#picked.index
            : longestPlay(this.plays)
    );

    readonly #playedAt = $derived.by(() => this.plays[this.index]?.playedAt ?? null);

    /** Its row, as the export records it. */
    readonly row = $derived.by(() => this.#row.value);

    pick(index: number): void {
        this.#picked = { day: this.#guide.day, index };
    }
}
