<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, peakColor } from '#lib/visualizations/themeColors.ts';
    import { otherColor } from '#lib/utils/dimensionColors.ts';
    import type { FieldHover } from './FaceField.svelte';

    /**
     * Every face as a dot, placed near the faces whose faceprints are most
     * alike: Photos' people come out as islands, the faces it met once as a
     * scatter between them, and where two islands touch, two people look
     * alike. Drawn as the layout forms, then still.
     */
    interface Props {
        faces: PrintedFace[];
        /** x, y for each face; null until the layout has a first frame. */
        positions: Float32Array | null;
        /** The colour of each of the people shown in colour, by person. */
        colours: Map<string, string>;
        /** The faces of the group the flipbook runs through, drawn larger. */
        picked: (face: PrintedFace) => boolean;
        /** The face the flipbook shows. */
        current: string | null;
        onPick: (face: PrintedFace) => void;
        onHover: (hover: FieldHover | null) => void;
    }

    let { faces, positions, colours, picked, current, onPick, onHover }: Props = $props();

    const PAD = 10;
    /** How far the pointer may be from a dot and still be on it. */
    const REACH = 9;

    let width = $state(0);
    let height = $state(0);
    let canvas = $state<HTMLCanvasElement>();
    let cutsVersion = $state(0);
    let hovered = $state<number | null>(null);

    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    /**
     * Positions to pixels: one scale for both axes, so distances stay true,
     * framed on all but the 1% furthest out on each side — a few strays
     * would shrink everyone else to a speck. The strays sit on the edge.
     */
    const frame = $derived.by(() => {
        if (!positions || !faces.length || width <= 0 || height <= 0) return null;
        const n = faces.length;
        const xs = Float32Array.from({ length: n }, (_, i) => positions![i * 2]).sort();
        const ys = Float32Array.from({ length: n }, (_, i) => positions![i * 2 + 1]).sort();
        const at = (list: Float32Array, q: number) => list[Math.round(q * (list.length - 1))];
        const [x0, x1, y0, y1] = [at(xs, 0.01), at(xs, 0.99), at(ys, 0.01), at(ys, 0.99)];
        const scale = Math.min(
            (width - 2 * PAD) / (x1 - x0 || 1),
            (height - 2 * PAD) / (y1 - y0 || 1)
        );
        const ox = (width - (x1 - x0) * scale) / 2;
        const oy = (height - (y1 - y0) * scale) / 2;
        const clamp = (value: number, size: number) => Math.min(size - 3, Math.max(3, value));
        return {
            x: (i: number) => clamp(ox + (positions![i * 2] - x0) * scale, width),
            y: (i: number) => clamp(oy + (positions![i * 2 + 1] - y0) * scale, height),
        };
    });
    const radius = $derived(
        Math.max(1.3, Math.min(3, 0.3 * Math.sqrt((width * height) / Math.max(1, faces.length))))
    );
    const currentIndex = $derived(current ? faces.findIndex((f) => f.uuid === current) : -1);

    $effect(() => {
        const at = currentIndex;
        if (at >= 0) wantCut(faces[at], 'small', 900);
    });

    $effect(() => {
        void cutsVersion;
        void themeStore.theme;
        const target = canvas;
        const f = frame;
        const over = hovered;
        const at = currentIndex;
        if (!target || width <= 0 || height <= 0) return;
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        if (!f) return;
        const c = chartColors();
        const neutral = otherColor();
        const peak = peakColor('photos');
        const dot = (i: number, r: number, fill: string, alpha: number) => {
            context.globalAlpha = alpha;
            context.fillStyle = fill;
            context.beginPath();
            context.arc(f.x(i), f.y(i), r, 0, Math.PI * 2);
            context.fill();
        };
        // The others first, then the people in colour, then the group picked.
        const lifted: number[] = [];
        for (let i = 0; i < faces.length; i++) {
            const face = faces[i];
            if (picked(face)) lifted.push(i);
            else if (!face.personKey || !colours.has(face.personKey)) dot(i, radius, neutral, 0.45);
        }
        for (let i = 0; i < faces.length; i++) {
            const colour = faces[i].personKey ? colours.get(faces[i].personKey!) : undefined;
            if (colour && !picked(faces[i])) dot(i, radius, colour, 0.85);
        }
        for (const i of lifted) dot(i, radius * 1.5, peak, 0.95);
        context.globalAlpha = 1;
        if (over != null) {
            context.strokeStyle = c.ink;
            context.lineWidth = 1.5;
            context.beginPath();
            context.arc(f.x(over), f.y(over), radius * 2.4, 0, Math.PI * 2);
            context.stroke();
        }
        if (at >= 0) {
            // The face the flipbook shows, lifted out of the cloud where it sits.
            const r = 20;
            const cx = Math.min(width - r - 2, Math.max(r + 2, f.x(at)));
            const cy = Math.min(height - r - 2, Math.max(r + 2, f.y(at)));
            const uuid = faces[at].uuid;
            const cut = peekCut(uuid, 'large') ?? peekCut(uuid, 'small');
            context.save();
            context.beginPath();
            context.arc(cx, cy, r, 0, Math.PI * 2);
            context.fillStyle = c.grid;
            context.fill();
            context.clip();
            if (cut) drawCut(context, cut, cx - r, cy - r, r * 2, 0.62);
            context.restore();
            context.beginPath();
            context.arc(cx, cy, r + 1, 0, Math.PI * 2);
            context.strokeStyle = c.surface;
            context.lineWidth = 4;
            context.stroke();
            context.strokeStyle = peak;
            context.lineWidth = 2.5;
            context.stroke();
        }
    });

    function find(event: MouseEvent): number {
        const f = frame;
        if (!f) return -1;
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const px = event.clientX - box.left;
        const py = event.clientY - box.top;
        let best = -1;
        let bestDistance = REACH * REACH;
        for (let i = 0; i < faces.length; i++) {
            const dx = f.x(i) - px;
            const dy = f.y(i) - py;
            const distance = dx * dx + dy * dy;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = i;
            }
        }
        return best;
    }

    function move(event: PointerEvent) {
        const i = find(event);
        hovered = i < 0 ? null : i;
        if (i < 0) {
            onHover(null);
            return;
        }
        const face = faces[i];
        onHover({
            uuid: face.uuid,
            asset: face.asset,
            taken: face.taken,
            text: face.person ?? (face.personFaces < 2 ? 'Seen once' : 'Not named'),
            clientX: event.clientX,
            clientY: event.clientY,
        });
    }
</script>

<div class="map" bind:clientWidth={width} bind:clientHeight={height}>
    <canvas
        bind:this={canvas}
        class:pointing={hovered != null}
        style:width="{width}px"
        style:height="{height}px"
        onpointermove={move}
        onpointerleave={() => {
            hovered = null;
            onHover(null);
        }}
        onclick={(event) => {
            const i = find(event);
            if (i >= 0) onPick(faces[i]);
        }}
    ></canvas>
</div>

<style>
    .map {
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

    canvas.pointing {
        cursor: pointer;
    }
</style>
