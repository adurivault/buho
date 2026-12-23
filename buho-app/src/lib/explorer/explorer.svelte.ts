import { untrack } from 'svelte';
import { moduleById, type DataModule, type ModuleId } from '#lib/data/modules.ts';
import type { ExplorerPoint } from '#lib/data/queries/points.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { explorerFilters, type ExplorerFiltersStore } from '#lib/stores/explorerFilters.svelte.ts';
import { themeStore } from '#lib/stores/themeStore.svelte.ts';
import type { FilterOrigin, FilterValue, NumericRange } from '#lib/types/filters.ts';
import { filterRange, filterValue } from '#lib/utils/filters.ts';
import {
    cyclicColors,
    orderedColors,
    otherColor,
    stickyColor,
    termColor,
} from '#lib/utils/dimensionColors.ts';
import type { ColorCategory } from '#lib/visualizations/constellation.ts';
import { peakColor } from '#lib/visualizations/themeColors.ts';
import {
    breakdowns,
    inWindow,
    markMatched,
    passesAll,
    topNSlices,
    valueTests,
    type BarredDimension,
    type CrossfilterTest,
    type DimensionSlice,
    type ValueDimension,
    type ViewWindow,
} from './crossfilter';
import {
    barCount,
    barOf,
    buildBars,
    rangeTest,
    type Bars,
    type NumericFormat,
    type NumericScale,
} from './numeric';
import {
    PointSearch,
    SEARCH_KEY,
    TERM_COLOR_KEY,
    followSearch,
    initialColoring,
    parseSearch,
    searchQuery,
    toggleColoring,
    withoutTerm,
    type SearchablePoint,
    type TermColoring,
} from './search';

/** Values a pie shows before it folds the rest into "Other". */
const PIE_SLICES = 15;

/** One thing the figures can count: how much of it a point holds, and how it reads. */
export interface ExplorerMeasure<P> {
    key: string;
    label: string;
    /** Shown under the toggle: what the number now counts. */
    hint?: string;
    of: (point: P) => number;
    format: (value: number) => string;
}

/** A dimension shown as a pie. */
export interface PieDimension<P> extends ValueDimension<P> {
    label: string;
    format?: (value: string) => string;
}

/** A dimension read as numbers: shown as a small bar chart, and filtered by range. */
export interface BarDimension<P> extends NumericScale, NumericFormat {
    key: string;
    label: string;
    /** A point's reading; null or NaN where it has none. */
    of: (point: P) => number | null;
    /** What to say of the points without a reading, after how much they weigh. */
    missing?: string;
    /** Whether its last bar comes round to its first, as a compass does. */
    cyclic?: boolean;
}

/** One figure of the bar along the bottom of an Explorer. */
export type Breakdown<P> = PieDimension<P> | BarDimension<P>;

/** The years the points span, a bar each. */
export const YEAR: BarDimension<ExplorerPoint> = {
    key: 'year',
    label: 'Year',
    of: ({ year }) => Number(year),
    format: String,
};

const isBarred = <P>(dimension: Breakdown<P>): dimension is BarDimension<P> => 'of' in dimension;
const isPie = <P>(dimension: Breakdown<P>): dimension is PieDimension<P> => !isBarred(dimension);

/** What a small bar chart draws. */
export interface Histogram {
    bars: Bars;
    /** What each bar weighs. */
    amounts: number[];
    /** What the points without a reading weigh. */
    missing: number;
}

export interface ExplorerConfig<P> {
    module: ModuleId;
    /** Every point, read once: the filters never read them again. */
    load: () => Promise<P[]>;
    /** What the bar along the bottom breaks the points down by, in order. */
    breakdowns: Breakdown<P>[];
    /** Dimensions another panel filters by value: a treemap's levels, a ranking. */
    dimensions?: ValueDimension<P>[];
    /** Dimensions another panel draws, broken down here to colour the constellation. */
    colorDimensions?: ValueDimension<P>[];
    /** Criteria that are not a value: a range, the map's viewport. Read reactively. */
    tests?: () => CrossfilterTest<P>[];
    /** What the figures can count; the first one is the default. */
    measures: ExplorerMeasure<P>[];
    /** Where the measure picked is kept, when another page shares it. */
    measureStore?: { readonly measure: string; set(key: string): void };
    /** The text a search looks through; the points then carry the `SearchablePoint` fields. */
    textOf?: (point: P) => string;
    /** The dimension that colours the constellation to begin with. */
    colorBy?: string;
}

/**
 * One Explorer: its points, the filters over them, and everything the page's
 * shared half shows — the constellation, the breakdowns, the search, the measure.
 *
 * A page builds one during its initialisation, hands it to `ExplorerShell`, and
 * derives its own panels from `selection` and `except`. The points stay out of
 * Svelte's reactivity (a history runs to a million of them): they are marked in
 * place, and `matchVersion` says when they were.
 */
export class Explorer<P extends ExplorerPoint> {
    readonly module: DataModule;
    readonly filters: ExplorerFiltersStore;
    readonly measures: ExplorerMeasure<P>[];
    /** The points in view that pass every filter. */
    readonly selection: Subset<P>;

    readonly #config: ExplorerConfig<P>;
    readonly #dimensions: ValueDimension<P>[];
    readonly #colorDimensions: ValueDimension<P>[];
    readonly #barDimensions: BarDimension<P>[];
    readonly #search: PointSearch<P & SearchablePoint> | null;

    points = $state.raw<P[]>([]);
    status = $state<'loading' | 'ready' | 'failed'>('loading');
    #revision = $state(0);

    /** The constellation's brush, as the chart moves it. */
    viewTimeDomain = $state.raw<[number, number] | null>(null);
    viewHourDomain = $state.raw<[number, number] | null>(null);
    /** The same, once per frame: what the breakdowns follow. */
    window = $state.raw<ViewWindow>({ time: null, hour: null });

    #pickedMeasure = $state<string | null>(null);
    #coloring = $state.raw<TermColoring>(initialColoring(null));

    constructor(config: ExplorerConfig<P>) {
        this.#config = config;
        this.module = moduleById(config.module);
        this.filters = explorerFilters[config.module];
        this.measures = config.measures;
        this.#barDimensions = config.breakdowns.filter(isBarred);
        const pies = config.breakdowns.filter(isPie);
        this.#colorDimensions = [...pies, ...(config.colorDimensions ?? [])];
        this.#dimensions = [...pies, ...(config.dimensions ?? [])].filter(
            (dimension, i, all) => all.findIndex(({ key }) => key === dimension.key) === i
        );
        this.#search = config.textOf ? new PointSearch<P & SearchablePoint>(config.textOf) : null;
        this.#coloring = initialColoring(config.colorBy ?? null);
        this.selection = this.except();

        $effect(() => {
            if (this.hasData) return this.#load();
        });
        // Several brush steps can land in one frame; the breakdowns only need the last.
        $effect(() => {
            const next = { time: this.viewTimeDomain, hour: this.viewHourDomain };
            const { time, hour } = untrack(() => this.window);
            if (next.time === time && next.hour === hour) return;
            const frame = requestAnimationFrame(() => (this.window = next));
            return () => cancelAnimationFrame(frame);
        });
        $effect(() => {
            const terms = this.searchTerms.length;
            untrack(() => (this.#coloring = followSearch(this.#coloring, terms)));
        });
    }

    /** Read the points; the returned function lets them go. */
    #load(): () => void {
        let current = true;
        this.#config.load().then(
            (points) => {
                if (!current) return;
                this.#search?.reset(points as (P & SearchablePoint)[]);
                this.points = points;
                this.status = 'ready';
            },
            (error) => {
                console.error(`Failed to load the ${this.module.id} points:`, error);
                if (current) this.status = 'failed';
            }
        );
        return () => {
            current = false;
            this.#search?.reset(null);
            this.points = [];
            this.status = 'loading';
        };
    }

    /** Whether the module holds rows to explore. */
    readonly hasData = $derived.by(() => dataStore.loaded[this.module.id] && !dataStore.isLoading);

    /** Goes up each time the points were changed in place, by {@link refresh}. */
    get revision(): number {
        return this.#revision;
    }

    /** The points were changed in place: draw and count them again. */
    refresh() {
        this.#revision += 1;
    }

    // --- Filters -----------------------------------------------------------

    /** Every filter in force as a test, the points marked for the search among them. */
    readonly tests = $derived.by((): CrossfilterTest<P>[] => {
        void this.points;
        const filters = this.filters.activeFilters;
        this.#search?.apply(filters);
        return [
            ...valueTests(filters, this.#dimensions),
            ...this.#rangeTests(),
            ...(this.#config.tests?.() ?? []),
            ...((this.#search?.tests() ?? []) as CrossfilterTest<P>[]),
        ];
    });

    #rangeTests(): CrossfilterTest<P>[] {
        return this.#barDimensions.flatMap(({ key, of, perUnit }) => {
            const range = this.range(key);
            if (!range) return [];
            const holds = rangeTest(range, perUnit);
            return [{ key, value: range, pass: (point: P) => holds(of(point)) }];
        });
    }

    #marks = 0;
    /** Goes up each time `matched` was set on the points: the charts redraw on it. */
    readonly matchVersion = $derived.by(() => {
        void this.#revision;
        markMatched(this.points, this.tests);
        return ++this.#marks;
    });

    /**
     * The points in view that pass every filter but those on `keys`: what a
     * panel draws when it sets those filters itself, so that it shows its
     * selection among the rest instead of emptying around it.
     */
    except(...keys: string[]): Subset<P> {
        return new Subset(this, keys);
    }

    /** Set a dimension's filter, or drop it with null. */
    filter(key: string, value: FilterValue | null, origin: FilterOrigin) {
        if (value === null) this.filters.removeFilter(key, origin);
        else this.filters.setFilter(key, value, origin);
    }

    /** The value a dimension is filtered on. */
    selected(key: string): string | null {
        return filterValue(this.filters.activeFilters, key);
    }

    /** The range a dimension is filtered on. */
    range(key: string): NumericRange | null {
        return filterRange(this.filters.activeFilters, key);
    }

    // --- Measure and breakdowns ----------------------------------------------

    /** What every figure counts right now. */
    readonly measure = $derived.by((): ExplorerMeasure<P> => {
        const key = this.#config.measureStore?.measure ?? this.#pickedMeasure;
        return this.measures.find((measure) => measure.key === key) ?? this.measures[0];
    });

    pickMeasure(key: string) {
        if (this.#config.measureStore) this.#config.measureStore.set(key);
        else this.#pickedMeasure = key;
    }

    /** How each numeric dimension is cut, over every point: filtering never moves its axis. */
    readonly #barred = $derived.by((): (BarredDimension & { bars: Bars })[] =>
        this.#barDimensions.map((dimension) => {
            const readings = Float64Array.from(this.points, (p) => dimension.of(p) ?? NaN);
            const bars = buildBars(readings, dimension);
            const count = barCount(bars);
            const barAt = Uint16Array.from(readings, (reading) => {
                const bar = barOf(reading, bars);
                return bar < 0 ? count : bar;
            });
            return { key: dimension.key, bars, count, barAt };
        })
    );

    /** What the bar along the bottom shows; a numeric dimension without a reading has no bars. */
    readonly breakdowns = $derived.by((): Breakdown<P>[] => {
        const empty = this.#barred.filter(({ count }) => count === 0).map(({ key }) => key);
        return this.#config.breakdowns.filter(({ key }) => !empty.includes(key));
    });

    readonly #totals = $derived.by(() => {
        void this.#revision;
        return breakdowns(this.points, {
            tests: this.tests,
            dimensions: this.#colorDimensions,
            barred: this.#barred,
            window: this.window,
            weight: this.measure.of,
        });
    });

    /** Each dimension's values and what they weigh, by key. */
    readonly slices = $derived.by((): Record<string, DimensionSlice[]> =>
        Object.fromEntries(
            Object.entries(this.#totals.values).map(([key, values]) => [
                key,
                topNSlices(values, PIE_SLICES),
            ])
        )
    );

    /** Each numeric dimension's bars and what they weigh, by key. */
    readonly histograms = $derived.by((): Record<string, Histogram> =>
        Object.fromEntries(
            this.#barred.map(({ key, bars, count }) => {
                const totals = this.#totals.bars[key];
                const amounts = Array.from(totals.subarray(0, count));
                return [key, { bars, amounts, missing: totals[count] }];
            })
        )
    );

    // --- Search --------------------------------------------------------------
    // The query sits in the filters with the other selections, so it narrows
    // every view the way a pie click does, and "Clear all filters" clears it.

    readonly searchRaw = $derived.by(() => searchQuery(this.filters.activeFilters));
    readonly searchTerms = $derived.by(() => parseSearch(this.searchRaw));
    readonly searching = $derived.by(() => this.searchTerms.length > 0);
    /** Each term's colour, in query order: the marks, the legend, the constellation. */
    readonly termColors = $derived.by(() => this.searchTerms.map((_, i) => termColor(i)));
    /** The terms, with their hits in the current selection. */
    readonly searchLegend = $derived.by(() => {
        const { points } = this.selection;
        const counts = this.#search?.count(points as (P & SearchablePoint)[]) ?? [];
        return this.searchTerms.map(({ label }, i) => ({
            label,
            count: counts[i] ?? 0,
            color: this.termColors[i],
        }));
    });

    setSearch(raw: string, origin: FilterOrigin = 'search') {
        this.filter(SEARCH_KEY, raw.trim() ? raw : null, origin);
    }

    removeTerm(label: string) {
        this.setSearch(withoutTerm(this.searchRaw, label));
    }

    /** Get the search ready ahead of the first keystroke. */
    warmSearch() {
        this.#search?.warm();
    }

    // --- Colours ---------------------------------------------------------------
    // What paints the constellation and stacks its bars: a dimension, the terms
    // of a search (see `followSearch` for when it takes over), or neither.

    readonly colorBy = $derived.by(() => this.#coloring.colorBy);
    readonly colorByTerm = $derived.by(() => this.colorBy === TERM_COLOR_KEY && this.searching);

    /** The value the constellation paints a point by; a new function each time that changes. */
    readonly colorOf = $derived.by((): ((point: P) => string) | null => {
        if (this.colorByTerm) return (point) => (point as P & SearchablePoint).searchTerm;
        const key = this.colorBy;
        const barred = this.#barDimensions.find((dimension) => dimension.key === key);
        if (barred) {
            const { bars } = this.#barred.find((dimension) => dimension.key === key)!;
            return (point) => {
                const bar = barOf(barred.of(point) ?? NaN, bars);
                return bar < 0 ? 'Other' : String(bar);
            };
        }
        const field = this.#colorDimensions.find((dimension) => dimension.key === key)?.field;
        return field ? (point) => point[field] as string : null;
    });

    /** Its values, in the order and the colours the breakdown (or the legend) shows them in. */
    readonly colorCategories = $derived.by((): ColorCategory[] => {
        const key = this.colorBy;
        if (this.colorByTerm) {
            return this.searchTerms.map(({ label }, i) => ({
                value: label,
                color: this.termColors[i],
            }));
        }
        if (key === null || this.colorOf === null) return [];
        const barred = this.#barred.find((dimension) => dimension.key === key);
        if (barred) {
            const { cyclic } = this.#barDimensions.find((dimension) => dimension.key === key)!;
            const colors = cyclic
                ? cyclicColors(barred.count)
                : orderedColors(this.module.id, barred.count);
            return [
                ...colors.map((color, bar) => ({ value: String(bar), color })),
                { value: 'Other', color: otherColor() },
            ];
        }
        return this.slices[key].map(({ value }) => ({ value, color: stickyColor(key, value) }));
    });

    toggleColor(key: string) {
        this.#coloring = toggleColoring(this.#coloring, key);
    }

    toggleTermColor() {
        this.toggleColor(TERM_COLOR_KEY);
    }

    /** The matched points' colour, read off the theme for the canvas. */
    readonly matchedColor = $derived.by(() => {
        void themeStore.theme;
        return peakColor(this.module.id);
    });
}

/** The points in view that pass every filter but some. See {@link Explorer.except}. */
class Subset<P extends ExplorerPoint> {
    readonly #explorer: Explorer<P>;
    readonly #exempt: string[];

    constructor(explorer: Explorer<P>, exempt: string[]) {
        this.#explorer = explorer;
        this.#exempt = exempt;
    }

    readonly #tests = $derived.by(() =>
        this.#explorer.tests.filter(({ key }) => !this.#exempt.includes(key))
    );
    /**
     * What the tests hold: a filter on an exempt key builds the tests again
     * without changing this, and so leaves the panel that set it alone — in the
     * middle of an animation, usually.
     */
    readonly #signature = $derived.by(() =>
        JSON.stringify(this.#tests.map(({ key, value }) => [key, value]))
    );

    /** Whether a point belongs; a new function each time the answer may change. */
    readonly passes = $derived.by((): ((point: P) => boolean) => {
        void this.#signature;
        void this.#explorer.revision;
        const { window } = this.#explorer;
        const tests = untrack(() => this.#tests);
        return (point) => inWindow(point, window) && passesAll(point, tests);
    });

    readonly points = $derived.by(() => this.#explorer.points.filter(this.passes));
}
