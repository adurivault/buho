import { describe, expect, it } from 'vitest';
import { hierarchy, type HierarchyNode } from 'd3';
import {
    fitText,
    headerHeight,
    layoutTreemap,
    minTileShare,
    rectMap,
    TREEMAP,
    type Rect,
} from './treemapLayout';
import type { SunburstNode } from './sunburstHierarchy';

const album = (name: string, ...tracks: number[]): SunburstNode => ({
    name,
    children: tracks.map((value, i) => ({ name: `${name} track ${i + 1}`, value })),
});

/** Two big artists, one too small to open, in rank order. */
function tree(): HierarchyNode<SunburstNode> {
    return hierarchy<SunburstNode>({
        name: 'All artists',
        children: [
            {
                name: 'The Lanterns',
                children: [album('Low Tide', 3000, 1000), album('Paper Moons', 1500, 500)],
            },
            { name: 'Mira Vale', children: [album('Glasshouse', 2000), album('Static', 1500)] },
            { name: 'Odd Fellow', children: [album('Small Hours', 200)] },
        ],
    })
        .sum((d) => d.value ?? 0)
        .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
}

const W = 600;
const H = 400;
const area = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);
const names = (tiles: { node: HierarchyNode<SunburstNode> }[]) =>
    tiles.map((t) => t.node.data.name);

describe('layoutTreemap', () => {
    it('shows two levels under the focus, each open tile before what it holds', () => {
        const tiles = layoutTreemap(tree(), W, H);
        expect(names(tiles)).toEqual([
            'The Lanterns',
            'Low Tide',
            'Paper Moons',
            'Mira Vale',
            'Glasshouse',
            'Static',
            'Odd Fellow',
        ]);
        expect(tiles.map((t) => t.level)).toEqual([1, 2, 2, 1, 2, 2, 1]);
    });

    it('fills the plot with the first level, in proportion to value', () => {
        const top = layoutTreemap(tree(), W, H).filter((t) => t.level === 1);
        for (const t of top) {
            expect(t.x0).toBeGreaterThanOrEqual(0);
            expect(t.y0).toBeGreaterThanOrEqual(0);
            expect(t.x1).toBeLessThanOrEqual(W);
            expect(t.y1).toBeLessThanOrEqual(H);
        }
        const [lanterns, mira] = top;
        // 6000 against 3500, give or take the gaps and the rounding.
        expect(area(lanterns) / area(mira)).toBeCloseTo(6000 / 3500, 0);
    });

    it('lays an open tile’s children under its header band', () => {
        const tiles = layoutTreemap(tree(), W, H);
        const lanterns = tiles[0];
        expect(lanterns.open).toBe(true);
        for (const child of tiles.slice(1, 3)) {
            expect(child.y0).toBeGreaterThanOrEqual(lanterns.y0 + headerHeight(lanterns));
            expect(child.x0).toBeGreaterThanOrEqual(lanterns.x0);
            expect(child.x1).toBeLessThanOrEqual(lanterns.x1);
            expect(child.y1).toBeLessThanOrEqual(lanterns.y1);
        }
    });

    it('draws a child too small for a header whole, with nothing inside it', () => {
        const tiles = layoutTreemap(tree(), W, H);
        const odd = tiles.find((t) => t.node.data.name === 'Odd Fellow')!;
        expect(odd.open).toBe(false);
        expect(names(tiles)).not.toContain('Small Hours');
    });

    it('names small tiles in the small type, and only them', () => {
        const tiles = layoutTreemap(tree(), W, H);
        const byName = (name: string) => tiles.find((t) => t.node.data.name === name)!;
        // A big open tile keeps the regular band…
        expect(byName('The Lanterns').small).toBe(false);
        expect(headerHeight(byName('The Lanterns'))).toBe(TREEMAP.header.regular);
        // …and so does a big tile inside it…
        expect(byName('Low Tide').small).toBe(false);
        // …while one too small for it takes the small type.
        const odd = byName('Odd Fellow');
        const fitsRegular =
            odd.x1 - odd.x0 >= TREEMAP.regularLabel.width &&
            odd.y1 - odd.y0 >= TREEMAP.regularLabel.height;
        expect(fitsRegular).toBe(false);
        expect(odd.small).toBe(true);
    });

    it('gives a tile drawn whole no band', () => {
        expect(headerHeight({ open: false, small: false })).toBe(0);
        expect(headerHeight({ open: true, small: true })).toBe(TREEMAP.header.small);
    });

    it('zooms by laying out the focus’s own subtree', () => {
        const lanterns = tree().children![0];
        const tiles = layoutTreemap(lanterns, W, H);
        expect(names(tiles.filter((t) => t.level === 1))).toEqual(['Low Tide', 'Paper Moons']);
        expect(names(tiles)).toContain('Low Tide track 1');
    });

    it('leaves out tiles that round to nothing', () => {
        const tiles = layoutTreemap(tree(), 60, 40);
        for (const t of tiles) expect(area(t)).toBeGreaterThan(0);
    });
});

describe('rectMap', () => {
    const from = { x0: 100, y0: 50, x1: 200, y1: 150 };
    const to = { x0: 0, y0: 0, x1: 600, y1: 400 };

    it('lays one rect onto the other', () => {
        expect(rectMap(from, to)(from)).toEqual(to);
        expect(rectMap(from, to)({ x0: 150, y0: 100, x1: 200, y1: 150 })).toEqual({
            x0: 300,
            y0: 200,
            x1: 600,
            y1: 400,
        });
    });

    it('is undone by the map the other way', () => {
        const r = { x0: 120, y0: 60, x1: 180, y1: 90 };
        expect(rectMap(to, from)(rectMap(from, to)(r))).toEqual(r);
    });
});

describe('fitText', () => {
    it('keeps what fits and cuts the rest with an ellipsis', () => {
        expect(fitText('Glasshouse', 100, 6)).toBe('Glasshouse');
        expect(fitText('Glasshouse', 36, 6)).toBe('Glass…');
    });

    it('gives up below three characters', () => {
        expect(fitText('Glasshouse', 12, 6)).toBe('');
        expect(fitText('Ok', 12, 6)).toBe('Ok');
    });
});

describe('minTileShare', () => {
    it('is the smallest tile over the plot, within a step', () => {
        const exact = TREEMAP.minTileArea / (W * H);
        const share = minTileShare(W, H);
        expect(share / exact).toBeGreaterThan(2 ** -0.125);
        expect(share / exact).toBeLessThan(2 ** 0.125);
    });

    it('keeps more of the hierarchy on a bigger plot', () => {
        expect(minTileShare(1200, 800)).toBeLessThan(minTileShare(W, H));
    });

    it('holds still while the plot is resized by a few pixels', () => {
        expect(minTileShare(W + 3, H)).toBe(minTileShare(W, H));
    });
});
