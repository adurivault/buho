import { hierarchy, treemap, type HierarchyNode, type HierarchyRectangularNode } from 'd3';

/**
 * The zoomable treemap's geometry, kept out of the component so it can be
 * tested without a DOM.
 *
 * A view shows two levels under its focus, like the sunburst's two rings: the
 * focus's children, and inside each one big enough to hold them, its own
 * children under a header band. A child too small for a header is drawn whole,
 * so a click on it means it and not some sliver inside it.
 */

export interface Rect {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

export interface TreemapTile<T> extends Rect {
    /** The node of the full hierarchy this tile stands for. */
    node: HierarchyNode<T>;
    /** 1 = a child of the focus, 2 = a grandchild. */
    level: 1 | 2;
    /** A level-1 tile drawn as a header band, its children laid out under it. */
    open: boolean;
    /** Labelled in the small type: the tile, or the band of an open one, is small. */
    small: boolean;
}

export const TREEMAP = {
    /** Height of the band that names an open tile, in each type size. */
    header: { regular: 18, small: 13 },
    /** Surface between the focus's children, so each reads as one unit. */
    groupGap: 2,
    /** Surface between the tiles inside one of them. */
    leafGap: 1,
    /** Below this, a child is drawn whole instead of opened. */
    minOpenWidth: 40,
    minOpenHeight: 30,
    /** From this size up a tile is labelled in the regular type, under it in the small. */
    regularLabel: { width: 72, height: 24 },
    /** The same for an open tile, whose band must leave room for what it holds. */
    regularHeader: { width: 100, height: 50 },
    /**
     * The smallest tile worth drawing, in square pixels: anything smaller goes
     * into "Other". About 6 × 6 — too small to name, big enough to be seen.
     */
    minTileArea: 36,
} as const;

/**
 * The share of its parent under which a node folds into "Other", for a plot of
 * this size: {@link TREEMAP.minTileArea} over the plot's area. A zoomed node
 * fills the plot, so the same share holds at every level.
 *
 * Stepped by quarter powers of two (~19%), so a window being resized
 * re-buckets the hierarchy a few times rather than on every pixel.
 */
export function minTileShare(width: number, height: number): number {
    const share = TREEMAP.minTileArea / Math.max(1, width * height);
    return 2 ** (Math.round(Math.log2(share) * 4) / 4);
}

/**
 * Lay out the view at `focus`, a node of a hierarchy already summed and sorted.
 * Tiles come in drawing order: each open tile before the tiles inside it.
 * Tiles that round to nothing are left out.
 */
export function layoutTreemap<T>(
    focus: HierarchyNode<T>,
    width: number,
    height: number
): TreemapTile<T>[] {
    const below = (n: HierarchyNode<T>) => n.depth - focus.depth;
    // The view is a hierarchy over the full one's nodes, cut two levels down;
    // a cut node weighs what its whole subtree weighs.
    const view = hierarchy<HierarchyNode<T>>(focus, (n) =>
        below(n) < 2 ? n.children : undefined
    ).sum((n) => (below(n) < 2 && n.children?.length ? 0 : (n.value ?? 0)));

    // Decided while laying out, from the tile's unrounded size, and remembered:
    // re-deciding after rounding could disagree at the threshold. Maps an open
    // tile to whether its band is in the small type.
    const opened = new Map<HierarchyRectangularNode<HierarchyNode<T>>, boolean>();
    const laid = treemap<HierarchyNode<T>>()
        .size([width, height])
        .round(true)
        .paddingInner((n) => (n.depth === 0 ? TREEMAP.groupGap : TREEMAP.leafGap))
        .paddingTop((n) => {
            const w = n.x1 - n.x0;
            const h = n.y1 - n.y0;
            if (n.depth !== 1 || w < TREEMAP.minOpenWidth || h < TREEMAP.minOpenHeight) return 0;
            const small = w < TREEMAP.regularHeader.width || h < TREEMAP.regularHeader.height;
            opened.set(n, small);
            return small ? TREEMAP.header.small : TREEMAP.header.regular;
        })(view);

    const tiles: TreemapTile<T>[] = [];
    const push = (n: HierarchyRectangularNode<HierarchyNode<T>>, level: 1 | 2) => {
        const w = n.x1 - n.x0;
        const h = n.y1 - n.y0;
        if (w < 1 || h < 1) return;
        const band = level === 1 ? opened.get(n) : undefined;
        const open = band !== undefined;
        const small = open
            ? band
            : w < TREEMAP.regularLabel.width || h < TREEMAP.regularLabel.height;
        tiles.push({ node: n.data, level, open, small, x0: n.x0, y0: n.y0, x1: n.x1, y1: n.y1 });
    };
    for (const child of laid.children ?? []) {
        push(child, 1);
        if (opened.has(child)) for (const grandchild of child.children ?? []) push(grandchild, 2);
    }
    return tiles;
}

/** Height of an open tile's band; 0 for a tile drawn whole. */
export function headerHeight(tile: { open: boolean; small: boolean }): number {
    if (!tile.open) return 0;
    return tile.small ? TREEMAP.header.small : TREEMAP.header.regular;
}

/** The affine map that lays `from` onto `to`, applied to any rect. */
export function rectMap(from: Rect, to: Rect): (r: Rect) => Rect {
    const kx = (to.x1 - to.x0) / (from.x1 - from.x0 || 1);
    const ky = (to.y1 - to.y0) / (from.y1 - from.y0 || 1);
    return (r) => ({
        x0: to.x0 + (r.x0 - from.x0) * kx,
        y0: to.y0 + (r.y0 - from.y0) * ky,
        x1: to.x0 + (r.x1 - from.x0) * kx,
        y1: to.y0 + (r.y1 - from.y0) * ky,
    });
}

/**
 * `text` cut to `maxWidth` pixels at `charWidth` pixels a character, with an
 * ellipsis; empty when fewer than three characters would fit, since "A…" names
 * nothing.
 */
export function fitText(text: string, maxWidth: number, charWidth: number): string {
    const max = Math.floor(maxWidth / charWidth);
    if (text.length <= max) return text;
    if (max < 3) return '';
    return `${text.slice(0, max - 1).trimEnd()}…`;
}
