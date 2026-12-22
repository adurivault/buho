<script lang="ts">
    import { onDestroy, untrack } from 'svelte';
    import { DeckMap, type LayerClasses } from '#lib/visualizations/deckMap.svelte.ts';
    import type { PositionBasePoint } from '#lib/data/queries/positionsQueries.ts';
    import {
        LOD_LEVELS,
        LOD_MIN_POINTS,
        buildPositions,
        cellIndex,
        computeBounds,
        lodLevel,
        representatives,
        type CellIndex,
        type MapBounds,
        type Representatives,
    } from '#lib/visualizations/locationMapData.ts';
    import type { ColorCategory, TooltipInfo } from '#lib/visualizations/constellation.ts';
    import { otherColor } from '#lib/utils/dimensionColors.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { hexToRgb, peakColor } from '#lib/visualizations/themeColors.ts';
    import { trackControl } from '#lib/analytics.ts';

    interface Props {
        data: PositionBasePoint[];
        /** Whether a point is selected: the others are dimmed. A new function redraws. */
        active: (point: PositionBasePoint) => boolean;
        width: number;
        height: number;
        // Emits the committed viewport box on pan/zoom end (map → constellation),
        // and whether somebody moved to it or the map only fitted the data.
        onViewportChange?: (bounds: MapBounds, moved: boolean) => void;
        formatTooltip?: (point: PositionBasePoint) => TooltipInfo;
        /** What the active points are painted by, as in the constellation. */
        colorField?: string | null;
        colorCategories?: ColorCategory[];
    }

    let {
        data,
        active,
        width,
        height,
        onViewportChange,
        formatTooltip,
        colorField = null,
        colorCategories = [],
    }: Props = $props();

    // Aligned with the constellation: matched = the positions peak, read off
    // the theme at each rebuild (deck.gl takes numbers, not var()); non-matched =
    // a warm grey (#6b645c) at low alpha (cf. ConstellationChart).
    const accentRgba = (alpha: number): [number, number, number, number] => [
        ...hexToRgb(peakColor('positions')),
        alpha,
    ];
    const DIMMED_RGBA: [number, number, number, number] = [107, 100, 92, 70];

    // Trail, drawn in the accent at lower alpha: segments between consecutive active
    // points in chronological order. A segment is drawn only when at least one of its
    // endpoints is inside the current viewport, so an out-and-back excursion is shown
    // truthfully while segments that would merely cut straight across the view (both
    // ends off-screen) are dropped.

    // --- Coloring by dimension -------------------------------------------
    const colorActive = $derived(!!colorField && colorCategories.length > 0);
    // value → rgba tuple (matched-point alpha), built once per category change.
    const colorRgbaMap = $derived.by(() => {
        const m = new Map<string, [number, number, number, number]>();
        for (const c of colorCategories) m.set(c.value, hexToRgba(c.color));
        return m;
    });

    /** "#RRGGBB" → deck.gl rgba tuple at the matched-point alpha (200). */
    function hexToRgba(hex: string): [number, number, number, number] {
        const h = hex.replace('#', '');
        return [
            parseInt(h.slice(0, 2), 16),
            parseInt(h.slice(2, 4), 16),
            parseInt(h.slice(4, 6), 16),
            200,
        ];
    }

    /** Fill for an active point: its dimension color when coloring, else the module's. */
    function activeColor(p: PositionBasePoint): [number, number, number, number] {
        if (!colorActive || !colorField) return accentRgba(200);
        const v = (p as unknown as Record<string, unknown>)[colorField] as string | undefined;
        return colorRgbaMap.get(v ?? '') ?? hexToRgba(otherColor());
    }

    let container: HTMLDivElement | null = null;
    // Derived buffers, rebuilt once per upload (never on highlight change).
    let positions: Float32Array = new Float32Array(0);
    let mapPoints: PositionBasePoint[] = [];
    let prevData: PositionBasePoint[] | null = null;
    // Level of detail: cell ids per level (built on first use, per upload), the
    // level currently drawn (null = every point), and the points standing in
    // for the rest at that level.
    let lodCells = new Map<number, CellIndex>();
    let drawnLevel: number | null = null;
    let drawn: Representatives = { dimmed: new Uint32Array(0), active: new Uint32Array(0) };

    let destroyed = false;
    // Connect the active points into a chronological trail (toggle on the map).
    let showPaths = $state(false);

    let tooltip = $state({
        visible: false,
        x: 0,
        y: 0,
        point: null as PositionBasePoint | null,
    });
    const tooltipInfo = $derived(
        tooltip.visible && tooltip.point && formatTooltip ? formatTooltip(tooltip.point) : null
    );

    function rebuild() {
        const built = buildPositions(data);
        positions = built.positions;
        mapPoints = built.mapPoints;
        lodCells = new Map();
        warmLevels();
    }

    // Build every level's cells in idle time after an upload, one per slice, so
    // a zoom gesture never pays for one the first time it crosses into it.
    let warmHandle = 0;
    function warmLevels() {
        cancelWarm();
        if (mapPoints.length < LOD_MIN_POINTS) return;
        const cells = lodCells;
        const pending = [...LOD_LEVELS];
        const step = () => {
            warmHandle = 0;
            if (destroyed || cells !== lodCells) return;
            const level = pending.shift();
            if (level === undefined) return;
            if (!cells.has(level)) cells.set(level, cellIndex(positions, level));
            warmHandle = idle(step);
        };
        warmHandle = idle(step);
    }

    // requestIdleCallback where it exists (not Safari), a timeout otherwise.
    const idle = (fn: () => void): number =>
        typeof requestIdleCallback === 'function'
            ? requestIdleCallback(fn, { timeout: 2000 })
            : window.setTimeout(fn, 50);
    function cancelWarm() {
        if (!warmHandle) return;
        if (typeof cancelIdleCallback === 'function') cancelIdleCallback(warmHandle);
        else clearTimeout(warmHandle);
        warmHandle = 0;
    }

    /** The detail level for the current zoom, or null to draw every point. */
    function currentLevel(): number | null {
        if (!deck.map || mapPoints.length < LOD_MIN_POINTS) return null;
        return lodLevel(deck.map.getZoom());
    }

    // Pick the points to draw at the current level, and pack them into the two
    // layers' buffers. O(N) over the points, run on a highlight, brush or color
    // change and when the zoom crosses into another level — never per frame.
    function selectDrawn() {
        drawnLevel = currentLevel();
        let cells: CellIndex | null = null;
        if (drawnLevel !== null) {
            cells = lodCells.get(drawnLevel) ?? cellIndex(positions, drawnLevel);
            lodCells.set(drawnLevel, cells);
        }
        drawn = representatives(mapPoints.length, (i) => active(mapPoints[i]), cells);
    }

    /** [lon, lat] of the given points, from the shared position buffer. */
    function gatherPositions(indices: Uint32Array): Float32Array {
        const out = new Float32Array(indices.length * 2);
        for (let k = 0; k < indices.length; k++) {
            out[k * 2] = positions[indices[k] * 2];
            out[k * 2 + 1] = positions[indices[k] * 2 + 1];
        }
        return out;
    }

    /** RGBA of the given active points, by dimension value or the module's own. */
    function gatherActiveColors(indices: Uint32Array): Uint8Array {
        const out = new Uint8Array(indices.length * 4);
        for (let k = 0; k < indices.length; k++) out.set(activeColor(mapPoints[indices[k]]), k * 4);
        return out;
    }

    // Segments between consecutive active points (time order), keeping only
    // those with at least one endpoint inside the current viewport.
    function buildTrailSegments(): {
        s: [number, number];
        t: [number, number];
    }[] {
        const b = deck.map?.getBounds();
        if (!b) return [];
        const west = b.getWest();
        const south = b.getSouth();
        const east = b.getEast();
        const north = b.getNorth();
        const inView = (lon: number, lat: number) =>
            lon >= west && lon <= east && lat >= south && lat <= north;

        const segs: { s: [number, number]; t: [number, number] }[] = [];
        let prev: [number, number] | null = null;
        for (const p of mapPoints) {
            if (!active(p)) continue;
            const cur: [number, number] = [p.lon, p.lat];
            if (prev && (inView(prev[0], prev[1]) || inView(cur[0], cur[1]))) {
                segs.push({ s: prev, t: cur });
            }
            prev = cur;
        }
        return segs;
    }

    function makePathLayer({ LineLayer }: LayerClasses): unknown {
        return new LineLayer({
            id: 'location-paths',
            data: buildTrailSegments(),
            getSourcePosition: (d: { s: [number, number] }) => d.s,
            getTargetPosition: (d: { t: [number, number] }) => d.t,
            getColor: accentRgba(140),
            getWidth: 1.4,
            widthUnits: 'pixels',
            widthMinPixels: 1,
        });
    }

    function onHover(info: { index: number; x: number; y: number }) {
        // The picked index is into the active layer's drawn subset.
        const p = info.index >= 0 ? mapPoints[drawn.active[info.index]] : undefined;
        if (!p) {
            if (tooltip.visible) tooltip = { ...tooltip, visible: false };
            return;
        }
        tooltip = { visible: true, x: info.x, y: info.y, point: p };
    }

    // Two stacked layers so active points always paint over the grey ones
    // (deck.gl draws later layers on top). Each layer carries only its own
    // subset, packed into binary buffers by `selectDrawn`: a transparent
    // instance still costs the GPU as much as a visible one.
    function makeLayer({ ScatterplotLayer }: LayerClasses, pass: 'dimmed' | 'active'): unknown {
        const isActive = pass === 'active';
        const indices = isActive ? drawn.active : drawn.dimmed;
        const attributes: Record<string, { value: ArrayBufferView; size: number }> = {
            getPosition: { value: gatherPositions(indices), size: 2 },
        };
        if (isActive && colorActive) {
            attributes.getFillColor = { value: gatherActiveColors(indices), size: 4 };
        }
        return new ScatterplotLayer({
            id: `location-points-${pass}`,
            // Non-iterable data: binary attributes must live under `data.attributes`.
            data: { length: indices.length, attributes },
            getFillColor: isActive ? accentRgba(200) : DIMMED_RGBA,
            radiusUnits: 'pixels',
            getRadius: 2,
            radiusMinPixels: 1,
            // Low alpha: dense areas emerge through accumulation (points only).
            opacity: 0.35,
            // Only the active points carry a tooltip.
            pickable: isActive,
            onHover: isActive ? onHover : undefined,
        });
    }

    function layers(classes: LayerClasses): unknown[] {
        const points = [makeLayer(classes, 'dimmed'), makeLayer(classes, 'active')];
        // Trail first, so the points paint over it.
        return showPaths ? [makePathLayer(classes), ...points] : points;
    }

    function refreshLayer() {
        selectDrawn();
        deck.draw();
    }

    // Coalesce color-buffer refreshes to one per frame: brushing pushes new
    // windows continuously, but the recolor is O(N) so we cap it at 60 fps.
    let refreshRaf = 0;
    function scheduleRefresh() {
        if (refreshRaf) return;
        refreshRaf = requestAnimationFrame(() => {
            refreshRaf = 0;
            refreshLayer();
        });
    }

    /** Whether the view is still the one `fit` chose, not one somebody moved to. */
    let fitted = false;
    /** Up while this component moves the camera: any other move is somebody's. */
    let placing = false;

    function place(move: () => void) {
        placing = true;
        move();
        placing = false;
    }

    function fit() {
        const b = computeBounds(data);
        if (!b || !deck.map) return;
        fitted = true;
        place(() => deck.map?.fitBounds(b, { padding: 24, animate: false }));
    }

    function emitViewport() {
        if (!deck.map || !onViewportChange) return;
        const b = deck.map.getBounds();
        onViewportChange(
            [
                [b.getWest(), b.getSouth()],
                [b.getEast(), b.getNorth()],
            ],
            !fitted
        );
    }

    const deck = new DeckMap({
        container: () => container,
        // The slot's size comes in as props (cf. the resize effect below); a
        // resize of the map's own would pass for somebody moving it.
        options: { trackResize: false },
        layers,
        onReady: (map) => {
            rebuild();
            prevData = data;
            map.on('load', fit);
            map.on('movestart', () => {
                if (!placing) fitted = false;
            });
            // Committed viewport only (on gesture end) → discrete geo filter.
            map.on('moveend', () => {
                emitViewport();
                // The trail keeps only segments touching the viewport, so it must
                // be rebuilt when the view moves (cheap; skipped when off).
                if (showPaths) scheduleRefresh();
            });
            // Crossing into another detail level swaps the drawn subset — once
            // per level, mid-gesture, so zooming out never draws the full set.
            map.on('zoom', () => {
                if (currentLevel() !== drawnLevel) scheduleRefresh();
            });
        },
    });

    onDestroy(() => {
        destroyed = true;
        if (refreshRaf) cancelAnimationFrame(refreshRaf);
        cancelWarm();
    });

    // New upload → rebuild the buffers, re-render, refit the view.
    $effect(() => {
        const d = data;
        if (!deck.ready) return;
        if (d === prevData) return;
        prevData = d;
        rebuild();
        refreshLayer();
        fit();
    });

    // Highlight, brush-window, trail-toggle or theme change (same data ref) →
    // rebuild the layers (color buffer + optional trail).
    $effect(() => {
        void themeStore.theme;
        void active;
        void showPaths;
        void colorField;
        void colorCategories;
        if (deck.ready) scheduleRefresh();
    });

    // Slot resize → let maplibre re-read the container size. A view nobody has
    // moved is fitted again: the viewport is a filter, and a narrower slot would
    // otherwise crop points out of every total on the page.
    $effect(() => {
        void width;
        void height;
        untrack(() => {
            place(() => deck.map?.resize());
            if (fitted) fit();
        });
    });
</script>

<div class="location-map" bind:this={container}>
    <button
        type="button"
        class="trail-toggle"
        class:active={showPaths}
        aria-pressed={showPaths}
        title="Connect points into a chronological trail"
        onclick={() => {
            trackControl('location-map', 'connect-points', !showPaths);
            showPaths = !showPaths;
        }}
    >
        Connect points
    </button>
    {#if tooltipInfo}
        <div class="chart-tooltip" style={`left:${tooltip.x}px; top:${tooltip.y}px;`}>
            {#if tooltipInfo.title}
                <strong>{tooltipInfo.title}</strong>
            {/if}
            {#each tooltipInfo.lines ?? [] as line, index (index)}
                <span>{line}</span>
            {/each}
            {#if tooltipInfo.hint}
                <span class="hint">{tooltipInfo.hint}</span>
            {/if}
        </div>
    {/if}
</div>

<style>
    .location-map {
        position: relative;
        width: 100%;
        height: 100%;
        border-radius: var(--radius-md);
        overflow: hidden;
    }

    .trail-toggle {
        position: absolute;
        top: 8px;
        right: 8px;
        z-index: 3;
        padding: 0.28rem 0.6rem;
        border-radius: var(--radius-pill);
        border: 1px solid hsl(var(--border));
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
        background: color-mix(in srgb, hsl(var(--card)) 88%, transparent);
        cursor: pointer;
        backdrop-filter: blur(2px);
    }

    .trail-toggle:hover {
        color: hsl(var(--foreground));
    }

    .trail-toggle.active {
        border-color: var(--module-accent);
        color: var(--module-accent);
    }
</style>
