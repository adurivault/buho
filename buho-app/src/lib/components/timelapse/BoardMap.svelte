<script lang="ts">
    /**
     * Everywhere the reader has been so far, a leg at a time: every one stays
     * as a thin line, so the roads taken most often build up, and the last
     * weeks run bright behind the place they lead to. The view widens with
     * everywhere been so far, or follows the last days.
     */
    import { untrack } from 'svelte';
    import ChipGroup from '#lib/components/visualizations/ChipGroup.svelte';
    import { trackControl } from '#lib/analytics.ts';
    import { SINCE_START } from '#lib/calendar/tally.ts';
    import type { TimelapseWindow } from '#lib/calendar/timelapse.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { DeckMap, type LayerClasses } from '#lib/visualizations/deckMap.svelte.ts';
    import { ADDITIVE_BLEND } from '#lib/visualizations/replayTrails.ts';
    import { hexToRgb, peakColor } from '#lib/visualizations/themeColors.ts';
    import {
        boundsOf,
        ease,
        legsBy,
        reachBy,
        type Frame,
        type Path,
    } from '#lib/visualizations/timelapseBoard.ts';

    interface Props {
        path: Path;
        frame: Frame;
        window: TimelapseWindow;
        viz: string;
        /** The view was asked to go somewhere: the film has to run on until it is there. */
        onMove: () => void;
    }

    let { path, frame, window: counted, viz, onMove }: Props = $props();

    type View = 'all' | 'follow';
    const VIEWS: { key: View; label: string }[] = [
        { key: 'all', label: 'Everywhere' },
        { key: 'follow', label: 'Follow' },
    ];
    let view = $state<View>('all');

    /** Legs a layer: a full one goes to the GPU once, the one being played at every frame. */
    const CHUNK = 4096;
    /** The most legs drawn bright, and the longest they stay so. */
    const RECENT_LEGS = 6000;
    const RECENT_DAYS = 45;
    /** The days the view keeps in frame when it follows. */
    const FOLLOW_DAYS = 12;
    /** How close the view goes, and how long it takes to get there. */
    const CLOSEST = 10.5;
    const VIEW_MS = 650;

    let container = $state<HTMLElement | null>(null);

    const recent = {
        from: new Float32Array(RECENT_LEGS * 2),
        to: new Float32Array(RECENT_LEGS * 2),
        colors: new Uint8Array(RECENT_LEGS * 4),
        glow: new Uint8Array(RECENT_LEGS * 4),
        widths: new Float32Array(RECENT_LEGS),
        count: 0,
    };
    let head: [number, number] | null = null;
    let done = 0;

    const rgb = $derived.by(() => {
        void themeStore.theme;
        return hexToRgb(peakColor('positions'));
    });

    /** The history cut into layers, each keeping its data so it is uploaded once. */
    const chunks = $derived(
        Array.from({ length: Math.ceil(path.count / CHUNK) }, (_, k) => {
            const start = k * CHUNK;
            const end = Math.min(start + CHUNK, path.count);
            const attributes = {
                getSourcePosition: { value: path.from.subarray(start * 2, end * 2), size: 2 },
                getTargetPosition: { value: path.to.subarray(start * 2, end * 2), size: 2 },
            };
            return { start, end, attributes, data: { length: end - start, attributes } };
        })
    );

    function layers({ LineLayer, ScatterplotLayer }: LayerClasses): unknown[] {
        const dark = themeStore.theme === 'dark';
        const [r, g, b] = rgb;
        const trail = (id: string, colors: Uint8Array, width: number, additive: boolean) =>
            new LineLayer({
                id,
                data: {
                    length: recent.count,
                    attributes: {
                        getSourcePosition: { value: recent.from, size: 2 },
                        getTargetPosition: { value: recent.to, size: 2 },
                        getColor: { value: colors, size: 4 },
                        getWidth: { value: recent.widths, size: 1 },
                    },
                },
                widthUnits: 'pixels',
                widthScale: width,
                parameters: additive ? ADDITIVE_BLEND : {},
                pickable: false,
            });
        return [
            ...chunks
                .filter((chunk) => chunk.start < done)
                .map(
                    (chunk, k) =>
                        new LineLayer({
                            id: `path-${k}`,
                            data:
                                chunk.end <= done
                                    ? chunk.data
                                    : { length: done - chunk.start, attributes: chunk.attributes },
                            getColor: [r, g, b, dark ? 46 : 60],
                            getWidth: 1.1,
                            widthUnits: 'pixels',
                            parameters: dark ? ADDITIVE_BLEND : {},
                            updateTriggers: { getColor: [r, g, b, dark] },
                            pickable: false,
                        })
                ),
            trail('recent-glow', recent.glow, 4, dark),
            trail('recent', recent.colors, 1, false),
            head &&
                new ScatterplotLayer({
                    id: 'head',
                    data: [head],
                    getPosition: (place: [number, number]) => place,
                    getFillColor: [r, g, b],
                    getLineColor: [255, 255, 255],
                    getRadius: 5,
                    getLineWidth: 2,
                    stroked: true,
                    radiusUnits: 'pixels',
                    lineWidthUnits: 'pixels',
                    updateTriggers: { getFillColor: [r, g, b] },
                    pickable: false,
                }),
        ];
    }

    const deck = new DeckMap({
        container: () => container,
        options: {
            // Read by the exports: see ReplayMap.
            canvasContextAttributes: { antialias: true, preserveDrawingBuffer: true },
            // Always in full, and so in the exports too: small, see the styles.
            attributionControl: { compact: false },
        },
        zoomButtons: true,
        layers,
        onReady: (map) => {
            map.on('load', () => {
                render({ index: frame.index, dt: Infinity });
            });
        },
    });

    function render({ index, dt }: Frame) {
        const { ends, from, to } = path;
        done = legsBy(ends, index);
        const days = Math.min(counted === SINCE_START ? RECENT_DAYS : counted, RECENT_DAYS);
        const start = Math.max(legsBy(ends, index - days), done - RECENT_LEGS);
        recent.count = done - start;
        recent.from.set(from.subarray(start * 2, done * 2));
        recent.to.set(to.subarray(start * 2, done * 2));
        const [r, g, b] = rgb;
        for (let k = 0; k < recent.count; k++) {
            const fresh = Math.max(0, 1 - (index - ends[start + k]) / days);
            recent.widths[k] = 0.8 + 1.7 * fresh;
            for (const [colors, alpha] of [
                [recent.colors, 235 * fresh],
                [recent.glow, 40 * fresh * fresh],
            ] as const) {
                colors[k * 4] = r;
                colors[k * 4 + 1] = g;
                colors[k * 4 + 2] = b;
                colors[k * 4 + 3] = alpha;
            }
        }
        head = done > 0 ? [to[done * 2 - 2], to[done * 2 - 1]] : null;
        look(index, dt);
        deck.draw();
    }

    /** Bring the view to what it holds, unless the reader has taken it over. */
    function look(index: number, dt: number) {
        const { map } = deck;
        if (!map || deck.moved) return;
        const bounds =
            view === 'follow'
                ? boundsOf(path.to, legsBy(path.ends, index - FOLLOW_DAYS), done, 0.04)
                : reachBy(path, done);
        const camera = bounds && map.cameraForBounds(bounds, { padding: 30, maxZoom: CLOSEST });
        if (!camera?.center || camera.zoom === undefined) return;
        const target = camera.center as { lng: number; lat: number };
        const now = map.getCenter();
        const far =
            Math.abs(map.getZoom() - camera.zoom) > 0.002 ||
            map.project(now).dist(map.project(camera.center)) > 0.5;
        if (!far) return;
        map.jumpTo({
            center: [
                ease(now.lng, target.lng, dt, VIEW_MS),
                ease(now.lat, target.lat, dt, VIEW_MS),
            ],
            zoom: ease(map.getZoom(), camera.zoom, dt, VIEW_MS),
        });
    }

    $effect(() => {
        void chunks;
        void rgb;
        void counted;
        void view;
        const now = frame;
        if (deck.ready) untrack(() => render(now));
    });

    function pick(next: View) {
        trackControl(viz, 'map-view', next);
        deck.moved = false;
        view = next;
        onMove();
    }
</script>

<div class="map">
    <div
        class="ground"
        bind:this={container}
        role="img"
        aria-label="Map of the places been so far"
    ></div>
    <div class="views" data-export-hide>
        <ChipGroup label="Map view" options={VIEWS} value={view} onPick={pick} />
    </div>
</div>

<style>
    .map {
        position: relative;
        flex: 1;
        min-height: 0;
        border-radius: var(--radius-sm);
        overflow: hidden;
    }

    .ground {
        position: absolute;
        inset: 0;
    }

    .ground :global(.maplibregl-ctrl-attrib) {
        padding: 0 5px;
        font-size: 9.5px;
        line-height: 1.5;
        color: hsl(var(--muted-foreground));
        background: hsl(var(--card) / 0.6);
    }

    .ground :global(.maplibregl-ctrl-attrib a) {
        color: inherit;
    }

    .views {
        position: absolute;
        top: 8px;
        left: 8px;
        padding: 3px;
        border-radius: var(--radius-pill);
        background: hsl(var(--card) / 0.85);
    }
</style>
