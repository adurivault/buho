import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { describe, expect, test, vi } from 'vitest';
import TreemapExplorer from './TreemapExplorer.svelte';
import { ExplorerFiltersStore } from '#lib/stores/explorerFilters.svelte.ts';
import { buildPathHierarchy, type TreemapNode } from '#lib/visualizations/treemapHierarchy.ts';

const album = (name: string, ...tracks: number[]): TreemapNode => ({
    name,
    filterKey: 'album_name',
    children: tracks.map((value, i) => ({
        name: `${name} ${i + 1}`,
        filterKey: 'track_name',
        value,
    })),
});
const artist = (name: string, ...albums: TreemapNode[]): TreemapNode => ({
    name,
    filterKey: 'artist_name',
    children: albums,
});

const DATA: TreemapNode = {
    name: 'All artists',
    children: [
        artist('The Lanterns', album('Low Tide', 3000, 1000), album('Paper', 1500)),
        artist('Mira Vale', album('Glasshouse', 2000), album('Static', 1500)),
    ],
};

const LEVELS = [
    { key: 'artist_name', other: 'Other artists' },
    { key: 'album_name', other: 'Other albums' },
    { key: 'track_name', other: 'Other tracks' },
];

function setup(data = DATA) {
    const filters = new ExplorerFiltersStore();
    render(TreemapExplorer, {
        props: {
            data,
            width: 800,
            height: 600,
            filters,
            levels: LEVELS,
            rootLabel: 'All artists',
        },
    });
    return filters;
}

/** A tile's name, as its label draws it. */
const tile = (name: string) =>
    [...document.querySelectorAll('g.tile text')].find((t) => t.textContent?.startsWith(name))!;

const crumbNames = () =>
    screen
        .getByRole('navigation', { name: 'Treemap path' })
        .querySelectorAll('button')
        .values()
        .map((b) => b.textContent)
        .toArray();

describe('TreemapExplorer', () => {
    test('opens on every artist, with their albums inside', () => {
        setup();
        expect(crumbNames()).toEqual(['All artists']);
        expect(tile('The Lanterns')).toBeDefined();
        expect(tile('Low Tide')).toBeDefined();
        expect(tile('Glasshouse')).toBeDefined();
    });

    test('a zoom settles on the new view, its labels back', async () => {
        setup();
        await fireEvent.click(tile('The Lanterns'));

        await waitFor(
            () => {
                expect(document.querySelectorAll('g.tile.exiting')).toHaveLength(0);
                expect(tile('Mira Vale')).toBeUndefined();
                const labels = [...document.querySelectorAll('g.tile g.label')];
                expect(labels.length).toBeGreaterThan(0);
                for (const label of labels) expect(label.getAttribute('opacity')).toBe('1');
            },
            { timeout: 3000 }
        );
        // The first album now fills the plot's top-left corner.
        expect(tile('Low Tide').closest('g.tile')!.getAttribute('transform')).toBe(
            'translate(0,0)'
        );
    });

    test('a click filters on the tile’s path, and the view follows it', async () => {
        const filters = setup();
        await fireEvent.click(tile('Mira Vale'));

        expect(filters.activeFilters).toEqual({ artist_name: 'Mira Vale' });
        await waitFor(() => expect(crumbNames()).toEqual(['All artists', 'Mira Vale']));
    });

    test('a click inside an open tile goes one level down, not two', async () => {
        const filters = setup();
        await fireEvent.click(tile('Low Tide'));

        expect(filters.activeFilters).toEqual({ artist_name: 'The Lanterns' });
        await waitFor(() => expect(crumbNames()).toEqual(['All artists', 'The Lanterns']));

        // The album is a tile of its own now; the next click opens it.
        await fireEvent.click(tile('Low Tide'));
        expect(filters.activeFilters).toEqual({
            artist_name: 'The Lanterns',
            album_name: 'Low Tide',
        });
    });

    test('the tooltip gives a tile’s share of the view, the labels never do', async () => {
        const filters = setup();
        const tooltip = async (name: string) => {
            await fireEvent.pointerEnter(tile(name).closest('g.tile')!);
            return document.querySelector('.chart-tooltip span')!.textContent;
        };
        const n = (value: number) => value.toLocaleString();

        expect(await tooltip('The Lanterns')).toBe(`${n(5500)} · ${n(61)}% of the total`);
        expect(await tooltip('Low Tide')).toBe(`${n(4000)} · ${n(44)}% of the total`);

        filters.setFilter('artist_name', 'The Lanterns');
        await waitFor(() => expect(crumbNames()).toEqual(['All artists', 'The Lanterns']));
        expect(await tooltip('Low Tide')).toBe(`${n(4000)} · ${n(73)}% of The Lanterns`);

        expect(document.querySelector('svg')!.textContent).not.toContain('%');
    });

    test('a share too small to round reads as under a tenth of a percent', async () => {
        render(TreemapExplorer, {
            props: {
                data: {
                    name: 'All artists',
                    children: [
                        { name: 'The Lanterns', value: 100_000 },
                        // Enough of them for a strip wide enough to draw.
                        ...Array.from({ length: 30 }, (_, i) => ({ name: `Duo ${i}`, value: 40 })),
                    ],
                },
                width: 800,
                height: 600,
                filters: new ExplorerFiltersStore(),
                levels: LEVELS,
                rootLabel: 'All artists',
            },
        });
        // Too narrow for a label; the bigger artist comes first.
        const [, small] = document.querySelectorAll('g.tile');
        await fireEvent.pointerEnter(small);
        expect(document.querySelector('.chart-tooltip span')).toHaveTextContent(
            `40 · <${(0.1).toLocaleString()}% of the total`
        );
    });

    test('a crumb steps back out, the first one clears the selection', async () => {
        const filters = setup();
        filters.setFilter('artist_name', 'The Lanterns');
        filters.setFilter('album_name', 'Low Tide');
        await waitFor(() => expect(crumbNames()).toHaveLength(3));

        await fireEvent.click(screen.getByRole('button', { name: 'The Lanterns' }));
        expect(filters.activeFilters).toEqual({ artist_name: 'The Lanterns' });

        await fireEvent.click(screen.getByRole('button', { name: 'All artists' }));
        expect(filters.activeFilters).toEqual({});
    });

    test('a second click on a selected track steps back to its album', async () => {
        const filters = setup();
        filters.setFilter('artist_name', 'Mira Vale');
        filters.setFilter('album_name', 'Static');
        await waitFor(() => expect(crumbNames()).toHaveLength(3));

        await fireEvent.click(tile('Static 1'));
        expect(filters.activeFilters).toMatchObject({ track_name: 'Static 1' });

        await fireEvent.click(tile('Static 1'));
        expect(filters.activeFilters).toEqual({ artist_name: 'Mira Vale', album_name: 'Static' });
    });

    test('⌘-click opens a tile’s link and leaves the filter alone', async () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        const linked = artist('Mira Vale', album('Static', 1500));
        const filters = setup({
            name: 'All artists',
            children: [{ ...linked, href: 'https://example.org/mira-vale' }],
        });

        await fireEvent.click(tile('Mira Vale'), { metaKey: true });
        expect(open).toHaveBeenCalledWith(
            'https://example.org/mira-vale',
            '_blank',
            expect.stringContaining('noopener')
        );
        expect(filters.activeFilters).toEqual({});

        await fireEvent.click(tile('Mira Vale'));
        expect(open).toHaveBeenCalledTimes(1);
        expect(filters.activeFilters).toEqual({ artist_name: 'Mira Vale' });
        open.mockRestore();
    });

    test('opening a group lights every tile in it, and its "—" takes no click', async () => {
        const level = (name: string, key: string) => ({ name, key });
        const searched = level('searched', 'action');
        const google = level('google', 'first_word');
        const filters = new ExplorerFiltersStore();
        render(TreemapExplorer, {
            props: {
                data: buildPathHierarchy(
                    [
                        { levels: [searched, google, level('google', 'label')], value: 5 },
                        { levels: [searched, google, level('google maps', 'label')], value: 4 },
                        { levels: [searched, google], value: 3 },
                        { levels: [searched, level('duckdb', 'label')], value: 4 },
                    ],
                    'All activity'
                ),
                width: 800,
                height: 600,
                filters,
                levels: ['action', 'site', 'first_word', 'label'].map((key) => ({
                    key,
                    other: 'Other',
                })),
                rootLabel: 'All activity',
            },
        });
        const opacity = (name: string) => tile(name).closest('g.tile')!.getAttribute('opacity');

        filters.setFilter('action', 'searched');
        filters.setFilter('first_word', 'google');
        await waitFor(() => expect(crumbNames()).toEqual(['All activity', 'searched', 'google']));
        await waitFor(() => expect(opacity('google maps')).toBe('1'), { timeout: 3000 });
        expect(opacity('google')).toBe('1');

        await fireEvent.click(tile('—'));
        expect(filters.activeFilters).toEqual({ action: 'searched', first_word: 'google' });

        await fireEvent.click(tile('google maps'));
        await waitFor(() => expect(opacity('—')).toBe('0.15'));
        expect(opacity('google maps')).toBe('1');
    });

    test('says so when there is nothing to draw', () => {
        render(TreemapExplorer, {
            props: {
                data: { name: 'All artists', children: [] },
                width: 800,
                height: 600,
                filters: new ExplorerFiltersStore(),
                levels: LEVELS,
                rootLabel: 'All artists',
            },
        });
        expect(screen.getByText('No data for this selection')).toBeInTheDocument();
    });
});
