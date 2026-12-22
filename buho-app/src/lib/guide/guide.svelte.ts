import { getContext, setContext } from 'svelte';
import { moduleById, type ModuleId } from '#lib/data/modules.ts';
import type { DateRange, DayAmount } from '#lib/data/queries/common.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
import { Reading } from '#lib/stores/reading.svelte.ts';
import { daysBetween } from '#lib/utils/dates.ts';
import { focusDay } from './days';
import { guideAbout, type GuideAbout } from './guides';

type Resolved<T> = { [K in keyof T]: Awaited<T[K]> };

export interface GuideConfig<R> {
    module: ModuleId;
    /** The export the guide is about, by its catalog id. */
    source: string;
    /** What the module's rows are, for the sentence that says none is this export's: "steps". */
    rows: string;
    /**
     * Reads the figures, by name, through the window picked at the top. The
     * days of `history` are the whole export's whatever the window: it is the
     * histogram the window is picked on.
     */
    read: (range: DateRange | undefined) => R;
    /** The days, where they come later than the figures. */
    history?: () => DayAmount[];
    /** Whether the window holds any of what the guide is about. */
    holds: (figures: Resolved<R>) => boolean;
    /** Whether the module's sample is one of this export. True by default. */
    sampled?: boolean;
    /** What is read, after "your": "export" by default. */
    subject?: string;
}

/**
 * The state behind a guide: the figures read from the export through a window,
 * the day being looked at, and what stands in the figures' place meanwhile.
 *
 * A guide reads the same with and without an export. Its prose is rendered on
 * the server for whoever arrives from a search, with nothing loaded: `blank`
 * then, and every figure in a sentence is a placeholder. It describes the data
 * and draws no conclusion about the person.
 */
export class Guide<R extends object = object> {
    readonly period = new GuidePeriod();
    readonly #config: GuideConfig<R>;
    readonly #reading: Reading<Resolved<R> | null>;

    #picked = $state<string | null>(null);
    /** The sample is being built. */
    sampling = $state(false);

    constructor(config: GuideConfig<R>) {
        this.#config = config;
        this.#reading = new Reading<Resolved<R> | null>({
            empty: null,
            wanted: () => (this.hasData ? this.period.key : null),
            read: () => readAll(config.read(this.period.range)),
        });
        $effect(() => {
            if (!this.hasData) this.period.clear();
        });
    }

    get module(): ModuleId {
        return this.#config.module;
    }

    get about(): GuideAbout {
        return guideAbout(this.module, this.#config.source);
    }

    get rows(): string {
        return this.#config.rows;
    }

    /** The module has rows, this export's or another's. */
    readonly hasData = $derived.by(() => dataStore.loaded[this.module] && !dataStore.isLoading);

    /** What `read` returned; null until it has. */
    readonly figures = $derived.by(() => (this.hasData ? this.#reading.value : null));

    /** Nothing read yet: the figures in the sentences are placeholders. */
    readonly blank = $derived(this.figures === null);

    /** There is something to draw, in the window picked. */
    readonly ready = $derived.by(() => this.figures !== null && this.#config.holds(this.figures));

    /** Every day of the export; `days` are the ones in the window. */
    readonly history = $derived.by((): DayAmount[] => {
        if (this.figures === null) return [];
        if (this.#config.history) return this.#config.history();
        return (this.figures as { history?: DayAmount[] }).history ?? [];
    });
    readonly days = $derived.by(() => this.period.within(this.history));

    /** Days from the first to the last in the window, both counted. */
    readonly spanDays = $derived.by(() => {
        const last = this.days.at(-1);
        return last ? daysBetween(this.days[0].date, last.date) : 0;
    });
    /** Those of them that hold nothing. */
    readonly emptyDays = $derived(this.spanDays - this.days.length);

    /** The exports the module's rows come from, and those other than this one. */
    readonly sources = $derived.by(() => (this.hasData ? dataStore.rowsBySource(this.module) : []));
    readonly elsewhere = $derived(
        this.sources.filter(({ source }) => source !== this.#config.source)
    );

    /** Whether they are all another's, so there is nothing for this guide to read. */
    readonly absent = $derived(
        this.sources.length > 0 && this.elsewhere.length === this.sources.length
    );

    /** Said in the place of a figure that cannot be drawn. */
    readonly placeholder = $derived.by(() => {
        const { subject = 'export', rows } = this.#config;
        if (!this.hasData) return `Drawn from your ${subject}, in this tab, once it is loaded.`;
        if (this.#reading.failed) return `Your ${subject} couldn’t be read.`;
        if (this.absent) {
            return `Drawn once ${this.about.label} ${rows} are loaded: the ones here come from elsewhere.`;
        }
        if (this.figures !== null && !this.ready) return 'Nothing in the period picked above.';
        return `Reading your ${subject}…`;
    });

    /* --- one day ---------------------------------------------------------------- */

    readonly dayList = $derived(this.days.map((day) => day.date));

    /** The day on screen: the one picked, or a full but ordinary one. */
    readonly day = $derived.by(() =>
        this.#picked !== null && this.dayList.includes(this.#picked)
            ? this.#picked
            : focusDay(this.days)
    );

    pickDay = (date: string): void => {
        this.#picked = date;
    };

    /** Picks a day and goes to its figure, whose anchor is `<module>-day`. */
    openDay = (date: string): void => {
        this.pickDay(date);
        document.getElementById(`${this.module}-day`)?.scrollIntoView({ behavior: 'smooth' });
    };

    /** What one day holds, read when the day changes. */
    ofDay<T>(read: (date: string) => Promise<T[]>): Reading<T[]> {
        return new Reading<T[]>({
            empty: [],
            wanted: () => (this.ready ? this.day : null),
            read: () => read(this.day!),
        });
    }

    /** Something else read through the window, again when `on` changes; null waits. */
    alongside<T>(
        empty: T,
        on: () => string | null,
        read: (range: DateRange | undefined) => Promise<T>,
        delay?: () => number
    ): Reading<T> {
        return new Reading<T>({
            empty,
            wanted: () => {
                const name = this.ready ? on() : null;
                return name === null ? null : `${this.period.key}|${name}`;
            },
            read: () => read(this.period.range),
            delay,
        });
    }

    /* --- the sample ----------------------------------------------------------------- */

    readonly isSample = $derived.by(() => dataStore.isSample(this.module));

    /** Whether an empty figure offers to be drawn with the sample. */
    readonly offersSample = $derived.by(
        () =>
            !this.hasData &&
            moduleById(this.module).hasDemo === true &&
            this.#config.sampled !== false
    );

    /** Built on request and behind a dynamic import, as on the welcome. */
    loadSample = async (): Promise<void> => {
        this.sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo(this.module);
        } finally {
            this.sampling = false;
        }
    };
}

/** A guide, whatever its figures: what the shell and the parts of the page read. */
export type AnyGuide = Pick<Guide, keyof Guide>;

/** Waits for several reads at once, keeping their names. */
async function readAll<R extends object>(reads: R): Promise<Resolved<R>> {
    const values = await Promise.all(Object.values(reads));
    return Object.fromEntries(
        Object.keys(reads).map((name, index) => [name, values[index]])
    ) as Resolved<R>;
}

/** A part of a guide: its anchor and its heading. */
export interface GuideStepEntry {
    /** The anchor the contents list links to and the analytics id, so it must be a literal. */
    id: string;
    title: string;
}

interface GuideContext {
    readonly guide: AnyGuide;
    readonly steps: GuideStepEntry[];
}

const KEY = Symbol('guide');

/** Hands the guide to its steps, figures and values. */
export const setGuideContext = (context: GuideContext) => setContext(KEY, context);

export const getGuideContext = () => getContext<GuideContext>(KEY);
