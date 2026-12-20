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
import type { SunburstNode } from './sunburstHierarchy';

const KEYS = ['artist_name', 'album_name', 'track_name'];
const keyOf = (n: HierarchyNode<SunburstNode>) => KEYS[n.depth - 1];

const root = hierarchy<SunburstNode>({
    name: 'All artists',
    children: [
        {
            name: 'The Lanterns',
            children: [
                {
                    name: 'Low Tide',
                    children: [
                        { name: 'Harbour', value: 3 },
                        { name: 'Undertow', value: 2 },
                    ],
                },
                { name: 'Other albums', isOther: true, value: 1 },
            ],
        },
        { name: 'Mira Vale', children: [{ name: 'Static', value: 4 }] },
    ],
}).sum((d) => d.value ?? 0);

const find = (...path: string[]) =>
    root.descendants().find((n) => pathKey(n) === ['All artists', ...path].join('\u0001'))!;

describe('selectionFocus', () => {
    it('is the root with nothing selected', () => {
        expect(selectionFocus(root, {}, keyOf)).toBe(root);
    });

    it('follows the filter down to the deepest node that has children', () => {
        const state = {
            artist_name: 'The Lanterns',
            album_name: 'Low Tide',
            track_name: 'Harbour',
        };
        expect(selectionFocus(root, state, keyOf)).toBe(find('The Lanterns', 'Low Tide'));
    });

    it('stops where the filter names nothing on the path', () => {
        expect(selectionFocus(root, { album_name: 'Low Tide' }, keyOf)).toBe(root);
    });

    it('takes the first value of a set', () => {
        const state = { artist_name: new Set(['Mira Vale', 'The Lanterns']) };
        expect(selectionFocus(root, state, keyOf)).toBe(find('Mira Vale'));
    });

    it('never focuses an "Other" bucket', () => {
        const state = { artist_name: 'The Lanterns', album_name: 'Other albums' };
        expect(selectionFocus(root, state, keyOf)).toBe(find('The Lanterns'));
    });
});

describe('nodeMatches', () => {
    const state = { artist_name: 'The Lanterns', track_name: 'Harbour' };

    it('dims what another branch holds', () => {
        expect(nodeMatches(find('Mira Vale'), state, KEYS, keyOf)).toBe(false);
        expect(nodeMatches(find('The Lanterns', 'Low Tide', 'Undertow'), state, KEYS, keyOf)).toBe(
            false
        );
    });

    it('keeps lit the ancestors of the selection', () => {
        expect(nodeMatches(find('The Lanterns', 'Low Tide'), state, KEYS, keyOf)).toBe(true);
        expect(nodeMatches(find('The Lanterns', 'Low Tide', 'Harbour'), state, KEYS, keyOf)).toBe(
            true
        );
    });
});

describe('isSelected', () => {
    it('is true only for the node the filter names', () => {
        const state = {
            artist_name: 'The Lanterns',
            album_name: 'Low Tide',
            track_name: 'Harbour',
        };
        expect(isSelected(find('The Lanterns', 'Low Tide', 'Harbour'), state, KEYS, keyOf)).toBe(
            true
        );
        expect(isSelected(find('The Lanterns', 'Low Tide', 'Undertow'), state, KEYS, keyOf)).toBe(
            false
        );
    });

    it('needs the whole path to match, not just the name', () => {
        const state = { artist_name: 'Mira Vale', track_name: 'Harbour' };
        expect(isSelected(find('The Lanterns', 'Low Tide', 'Harbour'), state, KEYS, keyOf)).toBe(
            false
        );
    });
});

describe('pathFilters', () => {
    it('names every level below the root', () => {
        expect(pathFilters(find('The Lanterns', 'Low Tide'), keyOf)).toEqual([
            ['artist_name', 'The Lanterns'],
            ['album_name', 'Low Tide'],
        ]);
        expect(pathFilters(root, keyOf)).toEqual([]);
    });
});

describe('hasSelection', () => {
    it('looks only at the hierarchy’s own keys', () => {
        expect(hasSelection({ year: 2020 }, KEYS)).toBe(false);
        expect(hasSelection({ album_name: 'Low Tide' }, KEYS)).toBe(true);
    });
});
