import { describe, expect, it } from 'vitest';
import { hierarchy, type HierarchyNode } from 'd3';
import {
    hasSelection,
    isSelected,
    nodeMatches,
    pathFilters,
    pathKey,
    selectionFocus,
} from './hierarchySelection';
import type { FilterState } from '#lib/types/filters.ts';
import type { TreemapNode } from './treemapHierarchy';

const KEYS = ['artist_name', 'album_name', 'track_name'];

const root = hierarchy<TreemapNode>({
    name: 'All artists',
    children: [
        {
            name: 'The Lanterns',
            filterKey: 'artist_name',
            children: [
                {
                    name: 'Low Tide',
                    filterKey: 'album_name',
                    children: [
                        { name: 'Harbour', filterKey: 'track_name', value: 3 },
                        { name: 'Undertow', filterKey: 'track_name', value: 2 },
                    ],
                },
                { name: 'Other albums', isOther: true, value: 1 },
            ],
        },
        {
            name: 'Mira Vale',
            filterKey: 'artist_name',
            children: [{ name: 'Static', filterKey: 'album_name', value: 4 }],
        },
    ],
}).sum((d) => d.value ?? 0);

/** The node at the end of a path of names below the root. */
const find = (...path: string[]) =>
    path.reduce<HierarchyNode<TreemapNode>>(
        (node, name) => node.children!.find((child) => child.data.name === name)!,
        root
    );

describe('selectionFocus', () => {
    it('is the root with nothing selected', () => {
        expect(selectionFocus(root, {})).toBe(root);
    });

    it('follows the filter down to the deepest node that has children', () => {
        const state = {
            artist_name: 'The Lanterns',
            album_name: 'Low Tide',
            track_name: 'Harbour',
        };
        expect(selectionFocus(root, state)).toBe(find('The Lanterns', 'Low Tide'));
    });

    it('stops where the filter names nothing on the path', () => {
        expect(selectionFocus(root, { album_name: 'Low Tide' })).toBe(root);
    });

    it('never focuses an "Other" bucket', () => {
        const state = { artist_name: 'The Lanterns', album_name: 'Other albums' };
        expect(selectionFocus(root, state)).toBe(find('The Lanterns'));
    });
});

describe('nodeMatches', () => {
    const state = { artist_name: 'The Lanterns', track_name: 'Harbour' };

    it('dims what another branch holds', () => {
        expect(nodeMatches(find('Mira Vale'), state, KEYS)).toBe(false);
        expect(nodeMatches(find('The Lanterns', 'Low Tide', 'Undertow'), state, KEYS)).toBe(false);
    });

    it('keeps lit the ancestors of the selection', () => {
        expect(nodeMatches(find('The Lanterns', 'Low Tide'), state, KEYS)).toBe(true);
        expect(nodeMatches(find('The Lanterns', 'Low Tide', 'Harbour'), state, KEYS)).toBe(true);
    });
});

/** Levels can be skipped: a query sits beside the word groups, at their depth. */
describe('a hierarchy with skipped levels', () => {
    const WORD_KEYS = ['action', 'first_word', 'label'];
    const query = (name: string): TreemapNode => ({ name, filterKey: 'label', value: 1 });
    const tree = hierarchy<TreemapNode>({
        name: 'All activity',
        children: [
            {
                name: 'searched',
                filterKey: 'action',
                children: [
                    {
                        name: 'google',
                        filterKey: 'first_word',
                        children: [query('google'), query('google maps')],
                    },
                    query('google'),
                    query('duckdb'),
                    { name: '—', isOther: true, value: 1 },
                ],
            },
        ],
    });
    const [group, google, duckdb, untitled] = tree.children![0].children!;
    const matches = (n: HierarchyNode<TreemapNode>, state: FilterState) =>
        nodeMatches(n, state, WORD_KEYS);

    it('tells apart two siblings of the same name on different dimensions', () => {
        expect(pathKey(group)).not.toBe(pathKey(google));
    });

    it('dims the siblings that lack the selected level and do not lead to it', () => {
        const state = { action: 'searched', label: 'duckdb' };
        expect(matches(duckdb, state)).toBe(true);
        expect(matches(tree.children![0], state)).toBe(true);
        expect(matches(group, state)).toBe(false);
        expect(matches(untitled, state)).toBe(false);
    });

    it('keeps lit a group that holds the selection', () => {
        expect(matches(group, { action: 'searched', label: 'google maps' })).toBe(true);
    });

    it('dims nothing for a value the tree does not show', () => {
        const state = { action: 'searched', first_word: 'python' };
        expect(matches(duckdb, state)).toBe(true);
        expect(matches(group, state)).toBe(false);
    });
});

describe('isSelected', () => {
    it('is true only for the node the filter names', () => {
        const state = {
            artist_name: 'The Lanterns',
            album_name: 'Low Tide',
            track_name: 'Harbour',
        };
        expect(isSelected(find('The Lanterns', 'Low Tide', 'Harbour'), state, KEYS)).toBe(true);
        expect(isSelected(find('The Lanterns', 'Low Tide', 'Undertow'), state, KEYS)).toBe(false);
    });

    it('needs the whole path to match, not just the name', () => {
        const state = { artist_name: 'Mira Vale', track_name: 'Harbour' };
        expect(isSelected(find('The Lanterns', 'Low Tide', 'Harbour'), state, KEYS)).toBe(false);
    });
});

describe('pathFilters', () => {
    it('names every level below the root', () => {
        expect(pathFilters(find('The Lanterns', 'Low Tide'))).toEqual([
            ['artist_name', 'The Lanterns'],
            ['album_name', 'Low Tide'],
        ]);
        expect(pathFilters(root)).toEqual([]);
    });
});

describe('hasSelection', () => {
    it('looks only at the hierarchy’s own keys', () => {
        expect(hasSelection({ year: '2020' }, KEYS)).toBe(false);
        expect(hasSelection({ album_name: 'Low Tide' }, KEYS)).toBe(true);
    });
});
