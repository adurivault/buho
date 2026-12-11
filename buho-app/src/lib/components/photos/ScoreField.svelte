<script lang="ts" module>
    import { onLibrariesChange } from '#lib/data/sources/applePhotos/previews.ts';

    /**
     * The tiles' pictures, decoded once at tile size and kept for the session:
     * changing the axes only moves them. Let go with the library they came from.
     */
    const bitmaps = new Map<string, ImageBitmap>();
    onLibrariesChange(() => {
        for (const bitmap of bitmaps.values()) bitmap.close();
        bitmaps.clear();
    });
</script>

<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { FieldPoint } from '#lib/data/queries/photosQueries.ts';
    import { previewFile } from '#lib/data/sources/applePhotos/previews.ts';
    import { layoutField } from '#lib/photos/field.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors } from '#lib/visualizations/themeColors.ts';
    import PhotoThumb from './PhotoThumb.svelte';

    /**
     * Every photo as one small tile, placed by two of its scores (see
     * `field.ts`). The tiles start grey and fill in with the pictures as their
     * previews are read, a few at a time. Drawn on a canvas: ten thousand
     * images in the page would not scroll.
     */
    interface Props {
        points: FieldPoint[];
        xLabel: string;
        yLabel: string;
        picked: string | null;
        onPick: (uuid: string) => void;
    }

    let { points, xLabel, yLabel, picked, onPick }: Props = $props();

    /** The size a tile's picture is decoded at, whatever the tile's size on screen. */
    const BITMAP_PX = 48;
    /** Previews read at once. */
    const CONCURRENCY = 6;

    let hostWidth = $state(0);
    let hostHeight = $state(0);
    let canvas = $state<HTMLCanvasElement>();

    /** Re-laid out when the photos or the box's shape change, not on every pixel. */
    const aspect = $derived(
        hostWidth > 0 && hostHeight > 0 ? Math.round((hostWidth / hostHeight) * 10) / 10 : 1.6
    );
    const layout = $derived(
        layoutField(
            points.map((p) => p.x),
            points.map((p) => p.y),
            aspect
        )
    );
    const tile = $derived(
        layout.cols && layout.rows
            ? Math.max(2, Math.floor(Math.min(hostWidth / layout.cols, hostHeight / layout.rows)))
            : 0
    );
    const width = $derived(tile * layout.cols);
    const height = $derived(tile * layout.rows);

    function drawTile(context: CanvasRenderingContext2D, index: number, empty: string) {
        const at = layout.tileOf[index];
        if (at < 0) return;
        const ratio = window.devicePixelRatio || 1;
        const size = tile * ratio;
        const x = (at % layout.cols) * size;
        const y = Math.floor(at / layout.cols) * size;
        const gap = size > 6 ? ratio : 0;
        const bitmap = bitmaps.get(points[index].uuid);
        if (bitmap) {
            context.drawImage(bitmap, x, y, size - gap, size - gap);
        } else {
            context.fillStyle = empty;
            context.fillRect(x, y, size - gap, size - gap);
        }
    }

    function draw() {
        if (!canvas || !tile) return;
        void themeStore.theme;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        const context = canvas.getContext('2d');
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        const empty = chartColors().grid;
        for (let i = 0; i < points.length; i++) drawTile(context, i, empty);
    }

    $effect(() => {
        void layout;
        void tile;
        void themeStore.theme;
        draw();
    });

    // Fill the tiles with their pictures, in a scattered order so the field
    // develops evenly rather than row by row.
    let generation = 0;
    $effect(() => {
        const list = points;
        const run = ++generation;
        if (!photoPreviews.available) return;
        const queue = list
            .map((p, i) => ({ uuid: p.uuid, index: i, order: Math.sin(i * 12.9898) }))
            .filter((item) => !bitmaps.has(item.uuid))
            .sort((a, b) => a.order - b.order);
        const worker = async () => {
            while (queue.length && run === generation) {
                const item = queue.pop()!;
                try {
                    const file = await previewFile(item.uuid, 'small');
                    if (!file || run !== generation) continue;
                    // Decoded small, then cut to its middle square once, so a
                    // redraw is a plain copy per tile.
                    const small = await createImageBitmap(file, {
                        resizeWidth: BITMAP_PX * 1.5,
                        resizeQuality: 'low',
                    });
                    const side = Math.min(small.width, small.height);
                    const bitmap = await createImageBitmap(
                        small,
                        (small.width - side) / 2,
                        (small.height - side) / 2,
                        side,
                        side,
                        { resizeWidth: BITMAP_PX, resizeHeight: BITMAP_PX, resizeQuality: 'low' }
                    );
                    small.close();
                    bitmaps.set(item.uuid, bitmap);
                    const context = canvas?.getContext('2d');
                    if (context) drawTile(context, item.index, chartColors().grid);
                } catch {
                    // A preview that does not decode (HEIC outside Safari) stays grey.
                }
            }
        };
        for (let k = 0; k < CONCURRENCY; k++) void worker();
    });
    onDestroy(() => generation++);

    // Hover and click, by tile.
    let hovered = $state<{ index: number; x: number; y: number } | null>(null);

    function indexAt(event: MouseEvent): number {
        if (!canvas || !tile) return -1;
        const box = canvas.getBoundingClientRect();
        const col = Math.floor((event.clientX - box.left) / tile);
        const row = Math.floor((event.clientY - box.top) / tile);
        if (col < 0 || row < 0 || col >= layout.cols || row >= layout.rows) return -1;
        return layout.photoAt[row * layout.cols + col];
    }

    function onMove(event: PointerEvent) {
        const index = indexAt(event);
        hovered = index < 0 ? null : { index, x: event.offsetX, y: event.offsetY };
    }

    function onClick(event: MouseEvent) {
        const index = indexAt(event);
        if (index >= 0) onPick(points[index].uuid);
    }

    const box = (index: number) => {
        const at = layout.tileOf[index];
        return { left: (at % layout.cols) * tile, top: Math.floor(at / layout.cols) * tile };
    };
    const pickedIndex = $derived(picked ? points.findIndex((p) => p.uuid === picked) : -1);
    const hoveredPoint = $derived(hovered ? points[hovered.index] : null);

    const day = (taken: string) => {
        const d = new Date(taken.replace(' ', 'T'));
        return Number.isNaN(d.getTime()) ? taken : d.toLocaleDateString();
    };
</script>

<div class="field">
    <span class="y-label">{yLabel} →</span>
    <div class="host" bind:clientWidth={hostWidth} bind:clientHeight={hostHeight}>
        <div class="plot" style:width="{width}px" style:height="{height}px">
            <canvas
                bind:this={canvas}
                style:width="{width}px"
                style:height="{height}px"
                onpointermove={onMove}
                onpointerleave={() => (hovered = null)}
                onclick={onClick}
                aria-label="{points.length.toLocaleString()} photos placed by {xLabel} and {yLabel}"
            ></canvas>
            {#if pickedIndex >= 0}
                {@const at = box(pickedIndex)}
                <span
                    class="mark picked"
                    style:left="{at.left}px"
                    style:top="{at.top}px"
                    style:width="{tile}px"
                    style:height="{tile}px"
                ></span>
            {/if}
            {#if hovered && hoveredPoint}
                {@const at = box(hovered.index)}
                <span
                    class="mark"
                    style:left="{at.left}px"
                    style:top="{at.top}px"
                    style:width="{tile}px"
                    style:height="{tile}px"
                ></span>
                <div
                    class="tip"
                    class:flip={hovered.x > width / 2}
                    class:up={hovered.y > height / 2}
                    style:left="{hovered.x}px"
                    style:top="{hovered.y}px"
                    role="tooltip"
                >
                    <div class="tip-photo">
                        <PhotoThumb uuid={hoveredPoint.uuid} fit="contain" />
                    </div>
                    <span>{day(hoveredPoint.taken)}</span>
                </div>
            {/if}
        </div>
    </div>
    <div class="x-label"><span>Lowest</span><span>{xLabel} →</span><span>Highest</span></div>
</div>

<style>
    .field {
        position: relative;
        display: grid;
        grid-template-columns: 1.25rem minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr) auto;
        gap: 0.35rem;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .y-label {
        writing-mode: vertical-rl;
        transform: rotate(180deg);
        align-self: center;
        justify-self: center;
        font-size: 0.72rem;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
        white-space: nowrap;
    }

    .host {
        min-width: 0;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .plot {
        position: relative;
    }

    canvas {
        display: block;
        cursor: pointer;
    }

    .mark {
        position: absolute;
        box-sizing: border-box;
        pointer-events: none;
        outline: 2px solid hsl(var(--foreground));
        outline-offset: 1px;
    }

    .mark.picked {
        outline: 2px solid var(--module-peak);
        outline-offset: 2px;
    }

    .tip {
        position: absolute;
        z-index: 5;
        width: 180px;
        padding: 5px;
        transform: translate(14px, 14px);
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-sm, 6px);
        background: hsl(var(--card));
        box-shadow: 0 4px 14px rgb(0 0 0 / 0.18);
        font-size: 0.72rem;
        pointer-events: none;
    }

    .tip.flip {
        transform: translate(calc(-100% - 14px), 14px);
    }

    .tip.up {
        transform: translate(14px, calc(-100% - 14px));
    }

    .tip.flip.up {
        transform: translate(calc(-100% - 14px), calc(-100% - 14px));
    }

    .tip-photo {
        aspect-ratio: 4 / 3;
        border-radius: 3px;
        overflow: hidden;
        margin-bottom: 3px;
    }

    .x-label {
        grid-column: 2;
        display: flex;
        justify-content: space-between;
        font-size: 0.72rem;
        color: hsl(var(--muted-foreground));
    }

    .x-label span:nth-child(2) {
        letter-spacing: 0.05em;
        text-transform: uppercase;
    }
</style>
