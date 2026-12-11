<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import { tokenAt, wallLayout } from '#lib/photos/flipbook.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, chartFont, fillColor } from '#lib/visualizations/themeColors.ts';
    import type { TrackHover } from './FaceTracks.svelte';

    /**
     * Every face of the group as a histogram made of faces: a column per year,
     * quarter or month, stacked with the faces taken then. Each face is ringed
     * in the colour of the guess picked; the face the flipbook shows stands
     * out, enlarged. Hovering one shows its photo, a click opens it in the
     * flipbook.
     */
    interface Props {
        faces: FlipFace[];
        index: number;
        /** A ring colour per face, by index; null for none. */
        rings: (string | null)[];
        onIndex: (index: number) => void;
        onHover: (hover: TrackHover | null) => void;
        describe: (index: number) => string;
    }

    let { faces, index, rings, onIndex, onHover, describe }: Props = $props();

    const AXIS = 16;
    /** Below this, a token is too small to show a face: it shows its colour. */
    const FACE_MIN = 9;
    /** How much of a token the face takes across. */
    const FILL = 0.66;

    let width = $state(0);
    let height = $state(0);
    let base = $state<HTMLCanvasElement>();
    let overlay = $state<HTMLCanvasElement>();
    let cutsVersion = $state(0);
    let hovered = $state<number | null>(null);

    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    const layout = $derived(wallLayout(faces, width, Math.max(0, height - AXIS)));
    const colors = $derived.by(() => {
        void themeStore.theme;
        return { ...chartColors(), fill: fillColor('photos'), font: chartFont('label') };
    });

    // Small cuts for every face, in the order they were taken, after the
    // flipbook's own.
    $effect(() => {
        const list = faces;
        if (!photoPreviews.available || layout.size < FACE_MIN) return;
        for (const face of list) wantCut(face, 'small', 0);
    });

    function setup(target: HTMLCanvasElement) {
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        return context;
    }

    function token(
        context: CanvasRenderingContext2D,
        i: number,
        x: number,
        y: number,
        side: number,
        large = false
    ) {
        const face = faces[i];
        const r = side / 2;
        const cx = x + r;
        const cy = y + r;
        const ring = rings[i];
        const cut =
            side >= FACE_MIN
                ? ((large ? peekCut(face.uuid, 'large') : undefined) ?? peekCut(face.uuid, 'small'))
                : undefined;
        context.save();
        context.beginPath();
        context.arc(cx, cy, r, 0, Math.PI * 2);
        if (cut) {
            context.fillStyle = colors.fill;
            context.globalAlpha = 0.35;
            context.fill();
            context.globalAlpha = 1;
            context.clip();
            drawCut(context, cut, x, y, side, FILL);
        } else {
            context.fillStyle = ring ?? colors.fill;
            context.globalAlpha = ring ? 0.9 : 0.55;
            context.fill();
        }
        context.restore();
        if (cut && ring) {
            context.beginPath();
            context.arc(cx, cy, r - 0.9, 0, Math.PI * 2);
            context.strokeStyle = ring;
            context.lineWidth = side >= 16 ? 2 : 1.4;
            context.stroke();
        }
    }

    $effect(() => {
        void cutsVersion;
        const target = base;
        const { tokens, size, bars } = layout;
        const c = colors;
        void rings;
        if (!target || width <= 0 || height <= 0) return;
        const context = setup(target);
        const gap = size >= 12 ? 2 : size >= 6 ? 1 : 0.5;
        for (const t of tokens) token(context, t.index, t.x + gap / 2, t.y + gap / 2, size - gap);
        const floor = height - AXIS;
        context.fillStyle = c.grid;
        context.fillRect(0, floor + 1, width, 1);
        context.font = c.font;
        context.textBaseline = 'top';
        let lastRight = -Infinity;
        for (const bar of bars) {
            if (!bar.label) continue;
            const labelWidth = context.measureText(bar.label).width;
            const x = layout.bucket === 'year' ? bar.x + bar.width / 2 - labelWidth / 2 : bar.x;
            if (x < lastRight + 6 || x + labelWidth > width) continue;
            if (layout.bucket !== 'year') {
                context.fillStyle = c.grid;
                context.fillRect(bar.x, floor - 3, 1, 5);
            }
            context.fillStyle = c.muted;
            context.fillText(bar.label, Math.max(0, x), floor + 4);
            lastRight = x + labelWidth;
        }
    });

    $effect(() => {
        void cutsVersion;
        const target = overlay;
        const { tokens, size } = layout;
        const c = colors;
        const at = index;
        const over = hovered;
        if (!target || width <= 0 || height <= 0) return;
        const context = setup(target);
        const mark = (i: number, grow: number, line: number) => {
            const t = tokens[i];
            if (!t) return;
            const side = Math.max(size * grow, size >= FACE_MIN ? 0 : size);
            const big = Math.min(Math.max(side, size), height - AXIS, width);
            const x = Math.min(width - big, Math.max(0, t.x + size / 2 - big / 2));
            const y = Math.min(height - AXIS - big, Math.max(0, t.y + size / 2 - big / 2));
            token(context, i, x, y, big, true);
            context.beginPath();
            context.arc(x + big / 2, y + big / 2, big / 2 + line / 2, 0, Math.PI * 2);
            context.strokeStyle = c.surface;
            context.lineWidth = line + 2;
            context.stroke();
            context.strokeStyle = c.ink;
            context.lineWidth = line;
            context.stroke();
        };
        if (over != null && over !== at) mark(over, 1.6, 1.5);
        mark(at, Math.max(2.2, 30 / Math.max(1, size)), 2);
    });

    function place(event: MouseEvent) {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        return tokenAt(layout, event.clientX - box.left, event.clientY - box.top);
    }

    function move(event: PointerEvent) {
        const found = place(event);
        hovered = found?.index ?? null;
        onHover(
            found
                ? {
                      index: found.index,
                      text: describe(found.index),
                      clientX: event.clientX,
                      clientY: event.clientY,
                  }
                : null
        );
    }
</script>

<div class="wall" bind:clientWidth={width} bind:clientHeight={height}>
    <canvas bind:this={base} style:width="{width}px" style:height="{height}px" aria-hidden="true"
    ></canvas>
    <canvas
        bind:this={overlay}
        class="overlay"
        class:pointing={hovered != null}
        style:width="{width}px"
        style:height="{height}px"
        onpointermove={move}
        onpointerleave={() => {
            hovered = null;
            onHover(null);
        }}
        onclick={(event) => {
            const found = place(event);
            if (found) onIndex(found.index);
        }}
    ></canvas>
</div>

<style>
    .wall {
        position: relative;
        width: 100%;
        height: 100%;
        min-height: 0;
        overflow: hidden;
    }

    canvas {
        position: absolute;
        inset: 0;
        display: block;
    }

    .overlay.pointing {
        cursor: pointer;
    }
</style>
