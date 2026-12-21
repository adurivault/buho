<script lang="ts">
    import * as d3 from 'd3';
    import { untrack } from 'svelte';
    import type { ExplorerFilterStore } from '#lib/types/filters.ts';
    import {
        bucketByShare,
        type OtherNames,
        type SunburstNode,
    } from '#lib/visualizations/sunburstHierarchy.ts';
    import {
        createSunburstColorScale,
        type ColorNode,
        type SunburstColorMode,
    } from '#lib/visualizations/sunburstColors.ts';
    import {
        fitText,
        headerHeight,
        layoutTreemap,
        minTileShare,
        rectMap,
        type Rect,
        type TreemapTile,
    } from '#lib/visualizations/treemapLayout.ts';
    import {
        filterScalar,
        hasSelection,
        isSelected,
        nodeMatches,
        pathFilters,
        pathKey,
        selectionFocus,
    } from '#lib/visualizations/hierarchySelection.ts';
    import { CHART } from '#lib/visualizations/d3/chart.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import { otherColor } from '#lib/utils/dimensionColors.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';

    /**
     * A zoomable treemap over the same hierarchy the sunburst draws, wired to
     * the same cross-filter: a click filters on the tile's path, and the view
     * follows the filter down to the deepest selected node that has children.
     * Two levels show at once; the path row above stands in for the sunburst's
     * centre, one crumb per level to step back out.
     */

    type Node = d3.HierarchyNode<SunburstNode>;
    type Tile = TreemapTile<SunburstNode> & { key: string };
    type TileSel = d3.Selection<SVGGElement, Tile, SVGGElement, unknown>;
    type TileTransition = d3.Transition<SVGGElement, Tile, SVGGElement, unknown>;

    interface Props {
        /** Raw hierarchy (pre-bucketing), as for the sunburst. */
        data: SunburstNode;
        width: number;
        /** Room for the path row and the plot together. */
        height?: number;
        filters: ExplorerFilterStore;
        /** depth (1-based) → store filter key. */
        keyByDepth: Record<number, string>;
        /** The first crumb, naming the whole hierarchy. */
        rootLabel: string;
        formatValue?: (value: number) => string;
        /** Bucket label per level for the "Other …" rollup, or a function of what it folds. */
        otherLabels?: OtherNames;
        /** Open a tile externally (e.g. Spotify). Return true if handled (skips filtering). */
        onLeafOpen?: (node: SunburstNode, event: MouseEvent) => boolean;
        canOpen?: (node: SunburstNode) => boolean;
        openHint?: string;
        colorMode?: SunburstColorMode;
        testId?: string;
    }

    let {
        data,
        width,
        height = 560,
        filters,
        keyByDepth,
        rootLabel,
        formatValue = (v: number) => Math.round(v).toLocaleString(),
        otherLabels = ['Other'],
        onLeafOpen,
        canOpen,
        openHint,
        colorMode = 'spectrum',
        testId = 'treemap-explorer',
    }: Props = $props();

    /** The path row and the gap under it; fixed in the CSS below. */
    const CRUMBS_HEIGHT = 34;
    const ZOOM_MS = 600;
    /**
     * The two label sizes: the chart type, and a smaller one for the tiles too
     * small to name in it (9px, set in the CSS below). Per size: the label's
     * inset, the average advance of a character, regular and bold, to fit names
     * without measuring, and the baselines of a band's name, a tile's name and
     * the value under it.
     */
    const TYPE = {
        regular: { pad: 5, char: 6.3, bold: 6.9, band: 13, name: 14, value: 28 },
        small: { pad: 3, char: 4.9, bold: 5.3, band: 9.5, name: 10, value: 20 },
    } as const;
    const DIMMED = 0.15;

    const keys = $derived(Object.values(keyByDepth));
    const hasData = $derived(!!data.children && data.children.length > 0);
    const plotWidth = $derived(Math.max(240, Math.floor(width)));
    const plotHeight = $derived(Math.max(200, Math.floor(height - CRUMBS_HEIGHT)));

    /**
     * Bucketed once per data and plot size: the most expensive step. What goes
     * into "Other" is what would be too small to see, so a bigger plot keeps
     * more; the theme never re-buckets.
     */
    const bucketed = $derived(
        bucketByShare(data, minTileShare(plotWidth, plotHeight), 0, otherLabels)
    );

    // Persistent, so an artist keeps its colour when the time window changes;
    // the same scale as the sunburst, so it keeps it across the two as well.
    const colorScale = $derived(
        createSunburstColorScale(colorMode, themeStore.theme === 'light' ? 'light' : 'dark')
    );

    let svgEl = $state<SVGSVGElement>();
    let hostEl = $state<HTMLDivElement>();

    /** Root → focus, for the path row. */
    let crumbs = $state.raw<Node[]>([]);

    let tooltip = $state({
        visible: false,
        x: 0,
        y: 0,
        path: '',
        value: '',
        openable: false,
    });

    let rootNode: Node | null = null;
    let focusNode: Node | null = null;
    /** What is on screen, for the next zoom to start from. */
    let tiles: Tile[] = [];
    let zooming = false;
    let zoomToken = 0;

    /**
     * A node's cross-filter dimension: explicit on geo nodes, whose levels can
     * be skipped, positional otherwise.
     */
    const keyOf = (node: Node) => node.data.filterKey ?? keyByDepth[node.depth];

    const displayName = (node: SunburstNode) => node.label ?? node.name;

    function tileColor(node: Node): string {
        if (node.data.isOther) return otherColor();
        // Walk up to the first-level ancestor, recording each step's rank among
        // its siblings — that path is what "branch" fans its shades over.
        const path: ColorNode[] = [];
        let n = node;
        while (n.depth > 1 && n.parent) {
            const siblings = n.parent.children ?? [];
            path.push({ depth: n.depth, index: siblings.indexOf(n), siblings: siblings.length });
            n = n.parent;
        }
        path.reverse();
        return colorScale.color(n.data.name, path);
    }

    function viewTiles(focus: Node): Tile[] {
        return layoutTreemap(focus, plotWidth, plotHeight).map((t) => ({
            ...t,
            key: pathKey(t.node),
        }));
    }

    function tileOpacity(t: Tile): number {
        const state = filters.activeFilters;
        return hasSelection(state, keys) && !nodeMatches(t.node, state, keys, keyOf) ? DIMMED : 1;
    }

    function setFocus(node: Node) {
        focusNode = node;
        crumbs = node.ancestors().reverse();
    }

    /** Make the filter name `node`'s path and nothing deeper. The root clears it. */
    function selectPath(node: Node) {
        const state = filters.activeFilters;
        const wanted = new Map(pathFilters(node, keyOf));
        for (const key of keys) {
            if (!wanted.has(key)) filters.removeFilter(key, 'treemap');
        }
        for (const [key, value] of wanted) {
            if (filterScalar(state, key) !== value) filters.setFilter(key, value, 'treemap');
        }
    }

    /**
     * What a click on a tile opens: the tile itself, or for one inside an open
     * tile, that open tile — a click goes one level down, never two.
     */
    const clickTarget = (t: Tile) => (t.level === 2 && t.node.parent ? t.node.parent : t.node);

    function onTileClick(event: MouseEvent, t: Tile) {
        if (!t.node.data.isOther && onLeafOpen?.(t.node.data, event)) {
            event.preventDefault();
            return;
        }
        const node = clickTarget(t);
        if (node.data.isOther) return;
        // A second click on what is selected steps back out of it.
        const selected = isSelected(node, filters.activeFilters, keys, keyOf);
        selectPath(selected && node.parent ? node.parent : node);
    }

    function positionTooltip(event: PointerEvent) {
        if (!hostEl) return;
        const rect = hostEl.getBoundingClientRect();
        let x = event.clientX - rect.left + 14;
        let y = event.clientY - rect.top + 14;
        const tw = 240;
        const th = 56;
        if (x + tw > rect.width) x = event.clientX - rect.left - tw - 14;
        if (y + th > rect.height) y = event.clientY - rect.top - th - 14;
        tooltip.x = Math.max(0, x);
        tooltip.y = Math.max(0, y);
    }

    /**
     * A tile's share of the view, which is the share of the plot it covers: of
     * everything at the top, of the node zoomed into below. The smallest tiles
     * drawn are under a tenth of a percent, and would read as "0%".
     */
    function shareOfView(node: Node, focus: Node): string {
        const share = (node.value ?? 0) / (focus.value || 1);
        const figure = share < 0.0005 ? `<${percent(0.001)}` : percent(share);
        return `${figure} of ${focus.parent ? displayName(focus.data) : 'the total'}`;
    }

    function showTooltip(event: PointerEvent, t: Tile) {
        tooltip.path = t.node
            .ancestors()
            .reverse()
            .slice(1)
            .map((a) => displayName(a.data))
            .join(' → ');
        const value = formatValue(t.node.value ?? 0);
        tooltip.value = focusNode ? `${value} · ${shareOfView(t.node, focusNode)}` : value;
        tooltip.openable = !t.node.data.isOther && !!canOpen?.(t.node.data);
        tooltip.visible = true;
        positionTooltip(event);
    }

    function hideTooltip() {
        tooltip.visible = false;
    }

    /** The name, then the value under it where the tile has the room. */
    function drawLabel(label: d3.Selection<SVGGElement, unknown, null, undefined>, t: Tile) {
        label.selectAll('*').remove();
        label.classed('small', t.small);
        const type = t.small ? TYPE.small : TYPE.regular;
        const room = t.x1 - t.x0 - 2 * type.pad;
        const name = displayName(t.node.data);
        const value = formatValue(t.node.value ?? 0);

        if (t.open) {
            const fitted = fitText(name, room, type.bold);
            if (!fitted) return;
            const text = label.append('text').attr('x', type.pad).attr('y', type.band);
            text.append('tspan').attr('font-weight', 600).text(fitted);
            const fullWidth = name.length * type.bold + 7 + value.length * type.char;
            if (fitted === name && fullWidth <= room) {
                text.append('tspan').attr('dx', 7).attr('fill-opacity', 0.75).text(value);
            }
            return;
        }

        const h = t.y1 - t.y0;
        // Room for the line above the baseline, and for the descenders below.
        if (h < type.name + 3) return;
        const fitted = fitText(name, room, type.char);
        if (!fitted) return;
        label.append('text').attr('x', type.pad).attr('y', type.name).text(fitted);
        if (h >= type.value + 3 && value.length * type.char <= room) {
            label
                .append('text')
                .attr('x', type.pad)
                .attr('y', type.value)
                .attr('fill-opacity', 0.75)
                .text(value);
        }
    }

    function enterTiles(enter: d3.Selection<d3.EnterElement, Tile, SVGGElement, unknown>): TileSel {
        const g = enter.append('g').attr('class', 'tile');
        g.append('rect');
        g.append('g').attr('class', 'label').attr('pointer-events', 'none').attr('fill', CHART.ink);
        g.on('click', (event, t) => onTileClick(event as MouseEvent, t))
            .on('pointerenter', (event, t) => showTooltip(event as PointerEvent, t))
            .on('pointermove', (event) => positionTooltip(event as PointerEvent))
            .on('pointerleave', hideTooltip);
        return g;
    }

    /** Everything about a tile but where it is. */
    function paint(sel: TileSel) {
        sel.style('cursor', (t) => (clickTarget(t).data.isOther ? null : 'pointer'));
        sel.select('rect')
            .attr('fill', (t) => tileColor(t.node))
            .attr('fill-opacity', (t) => (t.open ? 0.85 : 0.6));
        sel.each(function (t) {
            drawLabel(d3.select(this).select<SVGGElement>('g.label'), t);
        });
    }

    /**
     * The drawn rect: an open tile is only its header band, its children fill
     * the rest. Scaled with the tile while it zooms, so the band keeps its share.
     */
    function bodySize(t: Tile, r: Rect) {
        const h = r.y1 - r.y0;
        const band = (headerHeight(t) * h) / Math.max(1, t.y1 - t.y0);
        return {
            width: Math.max(0, r.x1 - r.x0),
            height: Math.max(0, t.open ? Math.min(h, band) : h),
        };
    }

    /** Where each tile is drawn right now, for a zoom to start from. */
    const placed = new WeakMap<SVGGElement, Rect>();

    function applyRect(el: SVGGElement, t: Tile, r: Rect) {
        // The four numbers only: a tile is a Rect too, and carries its node.
        placed.set(el, { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 });
        const size = bodySize(t, r);
        el.setAttribute('transform', `translate(${r.x0},${r.y0})`);
        const rect = el.firstElementChild!;
        rect.setAttribute('width', String(size.width));
        rect.setAttribute('height', String(size.height));
    }

    function placeNow(sel: TileSel, rectOf: (t: Tile) => Rect) {
        sel.each(function (t) {
            applyRect(this, t, rectOf(t));
        });
    }

    /** Glide each tile from where it is to `rectOf` it. */
    function placeAnimated(tr: TileTransition, rectOf: (t: Tile) => Rect): TileTransition {
        return tr.tween('place', function (t) {
            const to = rectOf(t);
            const from = placed.get(this) ?? to;
            const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
            return (k) =>
                applyRect(this, t, {
                    x0: lerp(from.x0, to.x0, k),
                    y0: lerp(from.y0, to.y0, k),
                    x1: lerp(from.x1, to.x1, k),
                    y1: lerp(from.y1, to.y1, k),
                });
        });
    }

    function layer() {
        return d3.select(svgEl!).select<SVGGElement>('g.tiles');
    }

    function stopMotion() {
        zoomToken += 1;
        zooming = false;
        const g = layer();
        g.selectAll('*').interrupt();
        g.selectAll('g.tile.exiting').remove();
    }

    /** Rebuild at the current focus, without motion: new data, a resize, a theme. */
    function render() {
        if (!svgEl) return;
        if (!hasData) {
            layer().selectAll('*').remove();
            rootNode = focusNode = null;
            tiles = [];
            crumbs = [];
            return;
        }

        const root = d3
            .hierarchy<SunburstNode>(bucketed)
            .sum((d) => d.value ?? 0)
            .sort(
                (a, b) =>
                    Number(a.data.isOther ?? false) - Number(b.data.isOther ?? false) ||
                    (b.value ?? 0) - (a.value ?? 0)
            );
        // Hand out the colours in rank order, as the sunburst's first ring
        // does, even when the view opens zoomed in.
        for (const child of root.children ?? []) tileColor(child);
        rootNode = root;
        setFocus(selectionFocus(root, filters.activeFilters, keyOf));
        tiles = viewTiles(focusNode!);

        stopMotion();
        const sel = layer()
            .selectAll<SVGGElement, Tile>('g.tile')
            .data(tiles, (t) => t.key)
            .join(
                enterTiles,
                (update) => update,
                (exit) => exit.remove()
            )
            .order();
        paint(sel);
        placeNow(sel, (t) => t);
        sel.select('g.label').attr('opacity', 1);
        sel.attr('opacity', tileOpacity);
    }

    /**
     * Zoom to `target`. Going in, the tile the target had grows to fill the
     * plot; going out, the old view shrinks into the tile it now is. Every other
     * tile rides the same map, so the eye keeps its place.
     */
    function zoomTo(target: Node) {
        if (!svgEl || !focusNode) return;
        const from = focusNode;
        const before = new Map(tiles.map((t) => [t.key, t]));
        const next = viewTiles(target);
        const after = new Map(next.map((t) => [t.key, t]));

        const viewport: Rect = { x0: 0, y0: 0, x1: plotWidth, y1: plotHeight };
        let mapFrom = viewport;
        let mapTo = viewport;
        if (target.ancestors().includes(from)) {
            const anchor = target
                .ancestors()
                .map((n) => before.get(pathKey(n)))
                .find(Boolean);
            if (anchor) mapFrom = anchor;
        } else if (from.ancestors().includes(target)) {
            const anchor = from
                .ancestors()
                .map((n) => after.get(pathKey(n)))
                .find(Boolean);
            if (anchor) mapTo = anchor;
        }
        const outward = rectMap(mapFrom, mapTo);
        const inward = rectMap(mapTo, mapFrom);

        stopMotion();
        const token = zoomToken;
        zooming = true;
        tiles = next;
        setFocus(target);
        hideTooltip();

        // Typed as a BaseType transition so the tiles' transitions can join it.
        const t = d3
            .select<d3.BaseType, unknown>(svgEl)
            .transition()
            .duration(ZOOM_MS)
            .ease(d3.easeCubicInOut);
        const joined = layer()
            .selectAll<SVGGElement, Tile>('g.tile')
            .data(next, (d) => d.key);

        const leaving = joined.exit<Tile>().classed('exiting', true).attr('pointer-events', 'none');
        leaving.select('g.label').attr('opacity', 0);
        placeAnimated(leaving.transition(t), outward).attr('opacity', 0).remove();

        const entering = enterTiles(joined.enter());
        paint(entering);
        placeNow(entering, inward);
        entering.attr('opacity', 0);

        const all = entering.merge(joined).order();
        paint(joined);
        all.select('g.label').attr('opacity', 0);
        placeAnimated(all.transition(t), (d) => d).attr('opacity', tileOpacity);
        all.select('g.label')
            .transition()
            .delay(ZOOM_MS * 0.6)
            .duration(ZOOM_MS * 0.4)
            .attr('opacity', 1);

        t.end()
            .then(() => {
                if (token !== zoomToken) return;
                zooming = false;
                updateHighlight();
            })
            .catch(() => {});
    }

    /** Dim what falls outside the selection; nothing moves. */
    function updateHighlight() {
        if (!svgEl || zooming) return;
        layer().selectAll<SVGGElement, Tile>('g.tile:not(.exiting)').attr('opacity', tileOpacity);
    }

    // Rebuild when the data, the size or the theme changes.
    $effect(() => {
        void svgEl;
        void bucketed;
        void plotWidth;
        void plotHeight;
        void colorScale;
        void formatValue;
        untrack(render);
    });

    // The view follows the filter: zoom when its focus moves, dim otherwise.
    $effect(() => {
        const state = filters.activeFilters;
        untrack(() => {
            if (!rootNode || !focusNode) return;
            const target = selectionFocus(rootNode, state, keyOf);
            if (target !== focusNode) zoomTo(target);
            else updateHighlight();
        });
    });
</script>

<div class="treemap-explorer" bind:this={hostEl} style={`width:${plotWidth}px`}>
    {#if hasData}
        <nav class="crumbs" aria-label="Treemap path">
            <ol>
                {#each crumbs as node, i (pathKey(node))}
                    <li>
                        {#if i > 0}<span class="sep" aria-hidden="true">›</span>{/if}
                        <button
                            type="button"
                            aria-current={i === crumbs.length - 1 ? 'location' : undefined}
                            title={i === 0 ? rootLabel : displayName(node.data)}
                            onclick={() => selectPath(node)}
                        >
                            {i === 0 ? rootLabel : displayName(node.data)}
                        </button>
                    </li>
                {/each}
            </ol>
            <span class="total">{formatValue(crumbs.at(-1)?.value ?? 0)}</span>
        </nav>
        <svg
            bind:this={svgEl}
            class="treemap-svg"
            width={plotWidth}
            height={plotHeight}
            viewBox={`0 0 ${plotWidth} ${plotHeight}`}
            data-testid={testId}
        >
            <g class="tiles"></g>
        </svg>
        {#if tooltip.visible}
            <div class="chart-tooltip" style={`left:${tooltip.x}px; top:${tooltip.y}px;`}>
                <strong>{tooltip.path}</strong>
                <span>{tooltip.value}</span>
                {#if tooltip.openable && openHint}
                    <span class="hint">{openHint}</span>
                {/if}
            </div>
        {/if}
    {:else}
        <div class="empty">No data for this selection</div>
    {/if}
</div>

<style>
    .treemap-explorer {
        position: relative;
        max-width: 100%;
    }

    .crumbs {
        height: 28px;
        margin-bottom: 6px;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-width: 0;
        font-size: var(--text-small);
    }

    .crumbs ol {
        display: flex;
        align-items: center;
        min-width: 0;
        margin: 0;
        padding: 0;
        list-style: none;
        overflow: hidden;
        white-space: nowrap;
    }

    .crumbs li {
        display: flex;
        align-items: center;
        min-width: 0;
    }

    /* The crumbs in between give way first: the first is the way back to the
       top, the last says where the view is. */
    .crumbs li:first-child {
        flex: none;
    }

    .crumbs li:last-child {
        flex-shrink: 0;
        max-width: 60%;
    }

    .crumbs button {
        min-width: 0;
        max-width: 14rem;
        overflow: hidden;
        text-overflow: ellipsis;
        padding: 0.2rem 0.4rem;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        color: hsl(var(--muted-foreground));
        font: inherit;
        cursor: pointer;
    }

    .crumbs button:hover {
        color: hsl(var(--foreground));
        background: hsl(var(--muted));
    }

    .crumbs button[aria-current] {
        color: hsl(var(--foreground));
        font-weight: 600;
    }

    .sep {
        color: hsl(var(--muted-foreground));
        padding: 0 0.1rem;
    }

    .total {
        flex: none;
        margin-left: auto;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .treemap-svg {
        display: block;
        overflow: hidden;
        font-family: var(--font-sans);
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        user-select: none;
    }

    /* Under the type scale on purpose, and only where the tile is small: a
       name that fits says more there than a larger one cut to two letters. */
    .treemap-svg :global(g.label.small) {
        font-size: 9px;
    }

    .empty {
        width: 100%;
        height: 600px;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0.5;
    }
</style>
