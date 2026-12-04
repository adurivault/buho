<script lang="ts">
    /**
     * Spotify Mapped: every track played, a dot where you were when it
     * started, in its artist's colour, on a basemap with no labels.
     *
     * The colours follow the view: the fifteen artists with the most plays on
     * screen wear one each, every other artist the muted remainder, under them.
     * The bar below is the view's plays, an artist a stretch; it names them on
     * hover, and a click lifts that artist's dots over the rest.
     */
    import { onMount, onDestroy, untrack } from 'svelte';
    import type { Map as MaplibreMap, IControl } from 'maplibre-gl';
    import type { MapboxOverlay } from '@deck.gl/mapbox';
    import { loadMaplibre } from '#lib/visualizations/maplibre.ts';
    import { BASEMAP_URL, quietTransform } from '#lib/visualizations/quietBasemap.ts';
    import {
        assignSlots,
        SPREAD_METERS,
        tallyInView,
        type MappedDataset,
        type MappedPlayRows,
        type ViewBounds,
    } from '#lib/calendar/mapped.ts';
    import { themeStore, type Theme } from '#lib/stores/themeStore.svelte.ts';
    import { hexToRgb } from '#lib/visualizations/themeColors.ts';
    import {
        otherColor,
        remainderColor,
        wideCategoricalColor,
        WIDE_PALETTE_SIZE,
    } from '#lib/utils/dimensionColors.ts';
    import { trackControl } from '#lib/analytics.ts';
    import ShareMenu from '#lib/components/ShareMenu.svelte';
    import type { ShareSource } from '#lib/export/index.ts';

    interface Props {
        mapped: MappedDataset;
        /** The rows `mapped` was built from: the tooltips read the names there. */
        plays: MappedPlayRows;
        /** The chart's name for analytics and the share menu's file. */
        viz?: string;
        /** The share menu's title. */
        title?: string;
    }

    let { mapped, plays, viz = 'listening-map', title = 'Spotify Mapped' }: Props = $props();

    // Read once: the chart's name does not change while it is on the page.
    // svelte-ignore state_referenced_locally
    const VIZ = viz;
    /** Artists with a colour of their own. */
    const TOP = WIDE_PALETTE_SIZE;
    /**
     * A dot's radius on the ground, a little over what packs a pile's
     * neighbours edge to edge: they overlap a touch, and a pile zoomed in on
     * closes up instead of opening holes. Zoomed out, the floor below takes
     * over and the pile shrinks with the map.
     */
    const DOT_METERS = SPREAD_METERS * 1.2;
    const DOT_MIN_PIXELS = 2;
    const DOT_ALPHA = 225;
    // Everything an artist picked in the bar is not.
    const DIM_ALPHA = 45;
    /** "Every other artist", where an artist's place would go. */
    const OTHERS = -1;

    /** The artist picked in the bar, as its place in `mapped.artists`; OTHERS for the rest. */
    let focus = $state<number | null>(null);

    /* ------------------------------------------------------------ the view */

    /** The part of the map on screen; null until the map has one. */
    let view = $state.raw<ViewBounds | null>(null);

    const tally = $derived(tallyInView(mapped, view, TOP));

    /**
     * Each coloured artist's slot, by name. Read back each time it is worked
     * out, so an artist that stays on top keeps its colour as the map moves.
     */
    let lastSlots = new Map<string, number>();
    const slots = $derived.by(() => {
        const top = tally.top.map((t) => mapped.artists[t.artist]);
        const next = assignSlots(
            top,
            untrack(() => lastSlots),
            TOP
        );
        lastSlots = next;
        return next;
    });

    /** Each artist's slot, by its place in `mapped.artists`; -1 for none. */
    const slotOf = $derived.by(() => {
        const out = new Int16Array(mapped.artists.length).fill(-1);
        const ids = new Map(mapped.artists.map((name, id) => [name, id]));
        for (const [name, slot] of slots) {
            const id = ids.get(name);
            if (id !== undefined) out[id] = slot;
        }
        return out;
    });

    const palette = $derived.by(() => {
        void themeStore.theme;
        return {
            slots: Array.from({ length: TOP }, (_, s) => wideCategoricalColor(s)),
            remainder: remainderColor(),
            dim: otherColor(),
        };
    });

    /** The colour an artist wears in the view. */
    const colorOf = (artist: number) => {
        const slot = slotOf[artist];
        return slot >= 0 ? palette.slots[slot] : palette.remainder;
    };

    /* ---------------------------------------------------------------- dots */

    /**
     * The two passes, as indices into the plays: under, and on top. Unpicked,
     * the coloured artists go on top of the rest; with an artist picked, its
     * dots go on top of everything else.
     */
    const passes = $derived.by(() => {
        const under: number[] = [];
        const over: number[] = [];
        for (let i = 0; i < mapped.count; i++) {
            const colored = slotOf[mapped.artist[i]] >= 0;
            const top =
                focus === null ? colored : focus === OTHERS ? !colored : mapped.artist[i] === focus;
            (top ? over : under).push(i);
        }
        return { under: Uint32Array.from(under), over: Uint32Array.from(over) };
    });

    /** Each pass's positions and colours, as deck.gl reads them. */
    const buffers = $derived.by(() => {
        const slotRgb = palette.slots.map(hexToRgb);
        const remainder = hexToRgb(palette.remainder);
        const dim = hexToRgb(palette.dim);
        const pack = (indices: Uint32Array, dimmed: boolean) => {
            const positions = new Float64Array(indices.length * 2);
            const colors = new Uint8Array(indices.length * 4);
            for (let k = 0; k < indices.length; k++) {
                const i = indices[k];
                const slot = slotOf[mapped.artist[i]];
                const rgb = dimmed ? dim : slot >= 0 ? slotRgb[slot] : remainder;
                positions[k * 2] = mapped.lon[i];
                positions[k * 2 + 1] = mapped.lat[i];
                colors[k * 4] = rgb[0];
                colors[k * 4 + 1] = rgb[1];
                colors[k * 4 + 2] = rgb[2];
                colors[k * 4 + 3] = dimmed ? DIM_ALPHA : DOT_ALPHA;
            }
            return { positions, colors, indices };
        };
        return {
            under: pack(passes.under, focus !== null),
            over: pack(passes.over, false),
        };
    });

    /* --------------------------------------------------------- dot tooltip */

    let tooltip = $state<{ x: number; y: number; play: number } | null>(null);

    const tooltipLines = $derived.by(() => {
        if (!tooltip) return null;
        const row = mapped.row[tooltip.play];
        const when = new Date(Number(plays.ms[row])).toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'UTC',
        });
        return {
            track: plays.track[row] ?? 'Unknown track',
            artist: plays.artist[row] ?? '',
            when,
            color: colorOf(mapped.artist[tooltip.play]),
        };
    });

    function onHover(info: { index: number; x: number; y: number; layer?: { id: string } | null }) {
        if (info.index < 0 || !info.layer) {
            if (tooltip) tooltip = null;
            return;
        }
        const pass = info.layer.id === 'mapped-over' ? buffers.over : buffers.under;
        tooltip = { x: info.x, y: info.y, play: pass.indices[info.index] };
    }

    /* ----------------------------------------------------------------- bar */

    interface Segment {
        /** An artist's place in `mapped.artists`, or OTHERS. */
        key: number;
        name: string;
        plays: number;
        color: string;
    }

    /** The view's plays, most-played artist first, every other artist last. */
    const segments = $derived.by<Segment[]>(() => {
        const out: Segment[] = tally.top.map((t) => ({
            key: t.artist,
            name: mapped.artists[t.artist],
            plays: t.plays,
            color: colorOf(t.artist),
        }));
        if (tally.others.plays > 0) {
            const n = tally.others.artists;
            out.push({
                key: OTHERS,
                name: `${n.toLocaleString()} other ${n === 1 ? 'artist' : 'artists'}`,
                plays: tally.others.plays,
                color: palette.remainder,
            });
        }
        return out;
    });

    let barWrap = $state<HTMLDivElement | null>(null);
    let barHover = $state<{ key: number; x: number } | null>(null);
    const hovered = $derived(
        barHover ? segments.find((segment) => segment.key === barHover!.key) : undefined
    );

    /** Where the bar's tooltip sits: above the pointer, kept inside the bar. */
    function hoverAt(key: number, clientX: number) {
        if (!barWrap) return;
        const box = barWrap.getBoundingClientRect();
        const x = Math.min(Math.max(clientX - box.left, 90), Math.max(90, box.width - 90));
        barHover = { key, x };
    }

    function hoverSegment(key: number, target: HTMLElement) {
        const box = target.getBoundingClientRect();
        hoverAt(key, box.left + box.width / 2);
    }

    const share = (n: number) =>
        tally.plays > 0 ? `${Math.round((n / tally.plays) * 100).toLocaleString()}%` : '';

    function pick(key: number) {
        focus = focus === key ? null : key;
        trackControl(VIZ, 'artist', focus === null ? 'none' : key === OTHERS ? 'others' : 'artist');
    }

    /* ----------------------------------------------------------------- map */

    let container = $state<HTMLDivElement | null>(null);
    let plate = $state<HTMLDivElement | null>(null);
    let map: MaplibreMap | null = null;
    let overlay: MapboxOverlay | null = null;
    let appliedTheme: Theme | null = null;
    let destroyed = false;
    let ready = $state(false);
    let ScatterplotLayerCtor: (new (props: unknown) => unknown) | null = null;

    function makeLayers(): unknown[] {
        if (!ScatterplotLayerCtor) return [];
        const pass = (id: string, data: typeof buffers.over, pickable: boolean) =>
            new ScatterplotLayerCtor!({
                id,
                // Non-iterable data: binary attributes live under `data.attributes`.
                data: {
                    length: data.indices.length,
                    attributes: {
                        getPosition: { value: data.positions, size: 2 },
                        getFillColor: { value: data.colors, size: 4 },
                    },
                },
                radiusUnits: 'meters',
                getRadius: DOT_METERS,
                radiusMinPixels: DOT_MIN_PIXELS,
                pickable,
                onHover: pickable ? onHover : undefined,
            });
        // The dimmed dots say nothing worth a tooltip.
        return [
            pass('mapped-under', buffers.under, focus === null),
            pass('mapped-over', buffers.over, true),
        ];
    }

    $effect(() => {
        void buffers;
        if (ready) untrack(() => overlay?.setProps({ layers: makeLayers() as never }));
    });

    function readView() {
        if (!map) return;
        const bounds = map.getBounds();
        view = {
            west: bounds.getWest(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            north: bounds.getNorth(),
        };
    }

    /**
     * Whether the reader has moved the map. The plays are rebuilt more than once
     * while an export settles: each rebuild frames them anew only until the
     * reader has taken the view over.
     */
    let moved = false;

    function frame() {
        if (!map || !mapped.bounds || moved) return;
        map.fitBounds(mapped.bounds, { padding: 24, animate: false });
        readView();
    }

    // New plays: the artists' places change, so a pick no longer names anyone.
    $effect(() => {
        void mapped;
        tooltip = null;
        barHover = null;
        untrack(() => {
            focus = null;
            frame();
        });
    });

    onMount(() => {
        void (async () => {
            const [maplibre, deckMapbox, deckLayers] = await Promise.all([
                loadMaplibre(),
                import('@deck.gl/mapbox'),
                import('@deck.gl/layers'),
            ]);
            if (destroyed || !container) return;
            ScatterplotLayerCtor = deckLayers.ScatterplotLayer as unknown as new (
                props: unknown
            ) => unknown;

            const theme = themeStore.theme;
            appliedTheme = theme;
            map = new maplibre.Map({
                container,
                style: BASEMAP_URL[theme],
                transformStyle: quietTransform,
                maxZoom: 19,
                // Kept for the share button, as in the replay: without it the
                // basemap's pixels are gone by the time an export reads them.
                // deck.gl's own canvas keeps its pixels by default.
                canvasContextAttributes: {
                    antialias: true,
                    preserveDrawingBuffer: true,
                },
            });
            map.dragRotate.disable();
            map.touchZoomRotate.disableRotation();
            const nav = new maplibre.NavigationControl({ showCompass: false });
            map.addControl(nav, 'top-right');
            (nav as unknown as { _container?: HTMLElement })._container?.setAttribute(
                'data-export-hide',
                ''
            );
            // Over the map, not interleaved into it: deck.gl's interleaved mode
            // reads MapLibre internals that MapLibre 6 no longer has.
            overlay = new deckMapbox.MapboxOverlay({
                interleaved: false,
                layers: makeLayers() as never,
            });
            map.addControl(overlay as unknown as IControl);
            for (const type of ['wheel', 'pointerdown', 'keydown'] as const) {
                container.addEventListener(type, () => (moved = true), { passive: true });
            }
            container.addEventListener('pointerleave', () => (tooltip = null));
            map.on('movestart', () => (tooltip = null));
            // Once the map has settled: recolouring while it moves would make
            // the dots flicker as the ranking shifts.
            map.on('moveend', readView);
            map.on('load', frame);
            ready = true;
        })();
    });

    onDestroy(() => {
        destroyed = true;
        map?.remove();
        map = null;
        overlay = null;
    });

    // Follow the app theme: reload the basemap, keeping camera and dots.
    $effect(() => {
        const theme = themeStore.theme;
        if (!ready || !map || theme === appliedTheme) return;
        appliedTheme = theme;
        map.setStyle(BASEMAP_URL[theme], { transformStyle: quietTransform });
    });

    const shareSource = $derived<ShareSource>({
        name: VIZ,
        title,
        element: () => plate,
    });
</script>

<div class="mapped">
    <div class="controls">
        <p class="summary">
            {tally.plays.toLocaleString()} plays in view, by {tally.artists.toLocaleString()}
            {tally.artists === 1 ? 'artist' : 'artists'}
        </p>
        <div class="spacer"></div>
        <ShareMenu source={shareSource} vizId={VIZ} floating={false} />
    </div>

    <div class="plate" bind:this={plate}>
        <div class="map-shell">
            <div class="map" bind:this={container}></div>
            {#if tooltip && tooltipLines}
                <div
                    class="chart-tooltip"
                    style:left="{tooltip.x + 12}px"
                    style:top="{tooltip.y + 12}px"
                >
                    <strong>{tooltipLines.track}</strong>
                    <span class="by">
                        <span class="swatch" style:background={tooltipLines.color}></span>
                        {tooltipLines.artist}
                    </span>
                    <span>{tooltipLines.when}</span>
                </div>
            {/if}
        </div>

        <div class="bar-wrap" bind:this={barWrap}>
            {#if segments.length}
                <div class="bar" role="group" aria-label="Artists in view">
                    {#each segments as segment (segment.key)}
                        <button
                            type="button"
                            class="segment"
                            class:faded={focus !== null && focus !== segment.key}
                            style:flex-grow={segment.plays}
                            style:background={segment.color}
                            aria-label="{segment.name}, {segment.plays.toLocaleString()} plays"
                            aria-pressed={focus === segment.key}
                            onpointerenter={(e) => hoverAt(segment.key, e.clientX)}
                            onpointermove={(e) => hoverAt(segment.key, e.clientX)}
                            onpointerleave={() => (barHover = null)}
                            onfocus={(e) => hoverSegment(segment.key, e.currentTarget)}
                            onblur={() => (barHover = null)}
                            onclick={() => pick(segment.key)}
                        ></button>
                    {/each}
                </div>
            {:else}
                <div class="bar empty"></div>
            {/if}
            {#if barHover && hovered}
                <div class="chart-tooltip bar-tip" style:left="{barHover.x}px">
                    <strong>{hovered.name}</strong>
                    <span>{hovered.plays.toLocaleString()} plays · {share(hovered.plays)}</span>
                </div>
            {/if}
        </div>
    </div>

    <p class="note">
        One dot per play, where you were when it started; plays in the same spot spread out round
        it. The bar is the plays in view, the fifteen artists with the most in colour: hover it for
        their names, click to pick one out.
    </p>
</div>

<style>
    .mapped {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .controls {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        flex-wrap: wrap;
    }

    .summary {
        margin: 0;
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .spacer {
        flex: 1;
    }

    .plate {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        background: hsl(var(--background));
    }

    .map-shell {
        position: relative;
        height: clamp(420px, 68vh, 760px);
        border-radius: var(--radius-md);
        overflow: hidden;
        border: 1px solid hsl(var(--border));
    }

    .map {
        width: 100%;
        height: 100%;
    }

    .by {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
    }

    .swatch {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 50%;
        flex: none;
    }

    .bar-wrap {
        position: relative;
    }

    /* One stretch per artist, as wide as their share of the view: hairline gaps
       in the page colour keep neighbours apart. */
    .bar {
        display: flex;
        gap: 1px;
        height: 14px;
        border-radius: var(--radius-pill);
        overflow: hidden;
    }

    .bar.empty {
        background: hsl(var(--muted));
    }

    .segment {
        flex: 1 1 0;
        min-width: 0;
        height: 100%;
        margin: 0;
        padding: 0;
        border: none;
        cursor: pointer;
        transition: opacity 120ms ease;
    }

    .segment.faded {
        opacity: 0.25;
    }

    .segment:focus-visible {
        outline: 2px solid hsl(var(--ring));
        outline-offset: -2px;
    }

    .bar-tip {
        bottom: calc(100% + 6px);
        transform: translateX(-50%);
        white-space: nowrap;
    }

    .note {
        margin: 0;
        max-width: 70ch;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    @media (prefers-reduced-motion: reduce) {
        .segment {
            transition: none;
        }
    }
</style>
