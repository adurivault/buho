import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExplorerPoint } from '#lib/data/queries/points.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { explorerFilters } from '#lib/stores/explorerFilters.svelte.ts';
import { Explorer, type BarDimension, type ExplorerConfig } from './explorer.svelte';
import { TERM_COLOR_KEY, type SearchablePoint } from './search';

interface Pt extends ExplorerPoint, SearchablePoint {
    service: string;
    channel: string;
    title: string;
    minutes: number;
}

const point = (
    x: number,
    y: number,
    service: string,
    channel: string,
    title: string,
    minutes: number
): Pt => ({
    x,
    y,
    at: '2024-03-01 10:00:00',
    matched: true,
    dow: String(x % 7),
    year: '2024',
    searchTerm: '',
    searchMask: 0,
    service,
    channel,
    title,
    minutes,
});

const POINTS = () => [
    point(1, 8, 'video', 'News', 'morning brief', 10),
    point(2, 9, 'video', 'Music', 'live set', 60),
    point(3, 20, 'search', '', 'live scores', 1),
    point(4, 22, 'maps', '', 'station', 2),
];

let stop = () => {};

/** An Explorer over `points`, as a page builds one, once they are in. */
async function start(
    config: Partial<ExplorerConfig<Pt>> = {},
    points = POINTS()
): Promise<Explorer<Pt>> {
    let explorer!: Explorer<Pt>;
    stop = $effect.root(() => {
        explorer = new Explorer<Pt>({
            module: 'activity',
            load: async () => points,
            breakdowns: [
                { key: 'service', field: 'service', label: 'Service' },
                { key: 'dayofweek', field: 'dow', label: 'Day' },
            ],
            dimensions: [{ key: 'channel', field: 'channel' }],
            measures: [
                { key: 'entries', label: 'Entries', of: () => 1, format: String },
                { key: 'minutes', label: 'Minutes', of: (p) => p.minutes, format: String },
            ],
            textOf: (p) => p.title,
            ...config,
        });
    });
    flushSync();
    await vi.waitFor(() => expect(explorer.status).not.toBe('loading'));
    return explorer;
}

const titles = (points: Pt[]) => points.map((p) => p.title);
const slice = (explorer: Explorer<Pt>, key: string) =>
    Object.fromEntries(explorer.slices[key].map(({ value, amount }) => [value, amount]));

beforeEach(() => {
    dataStore.reset();
    dataStore.loaded.activity = true;
});

afterEach(() => {
    stop();
    dataStore.reset();
    explorerFilters.activity.reset();
});

describe('loading', () => {
    it('says so when the points cannot be read', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const explorer = await start({ load: () => Promise.reject(new Error('no table')) });
        expect(explorer.status).toBe('failed');
        expect(error).toHaveBeenCalled();
        error.mockRestore();
    });

    it('lets the points go with the data, and ignores a load that lands after', async () => {
        let land = (_: Pt[]) => {};
        const loads = [() => Promise.resolve(POINTS()), () => new Promise<Pt[]>((r) => (land = r))];
        const explorer = await start({ load: () => loads.shift()!() });
        expect(explorer.points).toHaveLength(4);

        dataStore.loaded.activity = false;
        flushSync();
        expect(explorer.points).toEqual([]);
        expect(explorer.status).toBe('loading');

        dataStore.loaded.activity = true;
        flushSync();
        dataStore.loaded.activity = false;
        flushSync();
        land(POINTS());
        await Promise.resolve();
        expect(explorer.points).toEqual([]);
    });
});

describe('filters', () => {
    it('mark the points, narrow the selection, and leave their own pie whole', async () => {
        const explorer = await start();
        const before = explorer.matchVersion;
        explorer.filter('service', 'video', 'pie');

        expect(explorer.matchVersion).toBeGreaterThan(before);
        expect(explorer.points.map((p) => p.matched)).toEqual([true, true, false, false]);
        expect(titles(explorer.selection.points)).toEqual(['morning brief', 'live set']);
        expect(slice(explorer, 'service')).toEqual({ video: 2, search: 1, maps: 1 });
        expect(slice(explorer, 'dayofweek')).toEqual({ '1': 1, '2': 1 });
        expect(explorer.selected('service')).toBe('video');

        explorer.filter('service', null, 'pie');
        expect(explorer.selection.points).toHaveLength(4);
    });

    it('take a page’s own criteria, a range for one', async () => {
        const explorer: Explorer<Pt> = await start({
            tests: () => {
                const range = explorer?.range('minutes');
                if (!range) return [];
                const pass = (p: Pt) => p.minutes >= (range.min ?? 0);
                return [{ key: 'minutes', value: range, pass }];
            },
        });
        explorer.filter('minutes', { min: 5, max: null }, 'bar');
        expect(titles(explorer.selection.points)).toEqual(['morning brief', 'live set']);
    });

    it('give a panel the points its own filters leave out, untouched by them', async () => {
        const explorer = await start();
        const panel = explorer.except('channel', 'service');
        const points = panel.points;
        expect(points).toHaveLength(4);

        // Its own filters: the very same array, so its animation is not cut short.
        explorer.filter('channel', 'News', 'treemap');
        explorer.filter('service', 'video', 'treemap');
        expect(explorer.selection.points).toHaveLength(1);
        expect(panel.points).toBe(points);

        explorer.filter('dayofweek', '3', 'pie');
        expect(titles(panel.points)).toEqual(['live scores']);
    });
});

describe('a numeric dimension', () => {
    const LENGTH: BarDimension<Pt> = {
        key: 'length',
        label: 'Length',
        // The searches have no length to speak of.
        of: (p) => (p.service === 'search' ? null : p.minutes),
        perUnit: 0.1,
    };
    const barred = () =>
        start({ breakdowns: [{ key: 'service', field: 'service', label: 'Service' }, LENGTH] });

    it('is cut into bars, the points without a reading apart', async () => {
        const explorer = await barred();
        const { bars, amounts, missing } = explorer.histograms.length;
        // 2, 10 and 60 minutes, rounded to tens.
        expect(bars.edges).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(amounts).toEqual([1, 1, 0, 0, 0, 0, 1]);
        expect(missing).toBe(1);
        expect(explorer.slices).not.toHaveProperty('length');
    });

    it('filters by range, keeping its own bars and its axis', async () => {
        const explorer = await barred();
        const { bars } = explorer.histograms.length;
        explorer.filter('length', { min: 10, max: 70 }, 'bar');
        expect(titles(explorer.selection.points)).toEqual(['morning brief', 'live set']);
        expect(explorer.histograms.length.amounts).toEqual([1, 1, 0, 0, 0, 0, 1]);
        expect(slice(explorer, 'service')).toEqual({ video: 2 });

        explorer.filter('length', null, 'bar');
        explorer.filter('service', 'maps', 'pie');
        expect(explorer.histograms.length).toMatchObject({
            amounts: [1, 0, 0, 0, 0, 0, 0],
            missing: 0,
        });
        expect(explorer.histograms.length.bars).toBe(bars);
    });

    it('is left out when no point has a reading', async () => {
        const service = { key: 'service', field: 'service', label: 'Service' } as const;
        const never: BarDimension<Pt> = { key: 'altitude', label: 'Altitude', of: () => null };
        const explorer = await start({ breakdowns: [service, never, LENGTH] });
        expect(explorer.breakdowns.map(({ key }) => key)).toEqual(['service', 'length']);
    });

    it('paints a point in the colour of its bar', async () => {
        const explorer = await barred();
        explorer.toggleColor('length');
        const values = explorer.points.map((p) => explorer.colorOf!(p));
        expect(values).toEqual(['1', '6', 'Other', '0']);
        const categories = explorer.colorCategories.map(({ value }) => value);
        expect(categories).toEqual(['0', '1', '2', '3', '4', '5', '6', 'Other']);
        expect(new Set(explorer.colorCategories.map(({ color }) => color)).size).toBe(8);
    });
});

describe('the brush', () => {
    it('narrows the figures once per frame, and is not a filter', async () => {
        const explorer = await start();
        explorer.viewTimeDomain = [1, 3];
        explorer.viewHourDomain = [8.5, 24];
        flushSync();
        await vi.waitFor(() =>
            expect(titles(explorer.selection.points)).toEqual(['live set', 'live scores'])
        );
        expect(slice(explorer, 'service')).toEqual({ video: 1, search: 1 });
        expect(explorer.filters.hasActiveFilters).toBe(false);
        expect(explorer.points.every((p) => p.matched)).toBe(true);
    });
});

describe('the measure', () => {
    it('weighs the pies, the first one by default', async () => {
        const explorer = await start();
        expect(explorer.measure.key).toBe('entries');
        explorer.pickMeasure('minutes');
        expect(slice(explorer, 'service')).toEqual({ video: 70, maps: 2, search: 1 });
    });

    it('can live in a store another page shares', async () => {
        const store = $state({
            measure: 'minutes',
            set: (key: string) => void (store.measure = key),
        });
        const explorer = await start({ measureStore: store });
        expect(explorer.measure.key).toBe('minutes');
        explorer.pickMeasure('entries');
        expect(store.measure).toBe('entries');
        expect(explorer.measure.key).toBe('entries');
    });
});

describe('the search', () => {
    it('narrows every view, counts its terms and paints by them', async () => {
        const explorer = await start();
        explorer.setSearch('live, brief');
        flushSync();
        expect(titles(explorer.selection.points)).toEqual([
            'morning brief',
            'live set',
            'live scores',
        ]);
        expect(explorer.searchLegend.map(({ label, count }) => [label, count])).toEqual([
            ['live', 2],
            ['brief', 1],
        ]);
        expect(explorer.colorBy).toBe(TERM_COLOR_KEY);
        expect(explorer.colorOf?.(explorer.points[0])).toBe('brief');
        expect(explorer.colorCategories.map((c) => c.value)).toEqual(['live', 'brief']);

        explorer.removeTerm('live');
        expect(explorer.searchRaw).toBe('brief');
        explorer.setSearch('  ');
        flushSync();
        expect(explorer.filters.hasActiveFilters).toBe(false);
        expect(explorer.colorBy).toBeNull();
    });
});

describe('coloring', () => {
    it('follows a pie’s slices, or a dimension another panel draws', async () => {
        const explorer = await start({
            colorBy: 'channel',
            colorDimensions: [{ key: 'channel', field: 'channel' }],
        });
        expect(explorer.colorOf?.(explorer.points[0])).toBe('News');
        expect(explorer.breakdowns.map(({ key }) => key)).not.toContain('channel');

        explorer.toggleColor('service');
        expect(explorer.colorOf?.(explorer.points[0])).toBe('video');
        expect(explorer.colorCategories.map((c) => c.value)).toEqual(['video', 'search', 'maps']);
        explorer.toggleColor('service');
        expect(explorer.colorOf).toBeNull();
    });
});

describe('points changed in place', () => {
    it('are counted again after a refresh', async () => {
        const explorer = await start();
        expect(slice(explorer, 'service')).toMatchObject({ maps: 1 });
        const { passes } = explorer.selection;
        explorer.points[3].service = 'video';
        explorer.refresh();
        expect(slice(explorer, 'service')).toEqual({ video: 3, search: 1 });
        expect(explorer.selection.passes).not.toBe(passes);
    });
});
