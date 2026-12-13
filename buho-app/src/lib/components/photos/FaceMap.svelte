<script lang="ts">
    import { onDestroy, untrack } from 'svelte';
    import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import { fitFlat, fitSpace, project, toSpace, type View } from '#lib/photos/projection.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, peakColor } from '#lib/visualizations/themeColors.ts';
    import { otherColor } from '#lib/utils/dimensionColors.ts';
    import type { FieldHover } from './FaceField.svelte';

    /**
     * Every face as a dot, placed near the faces whose faceprints are most
     * alike: Photos' people come out as islands, the faces it met once as a
     * scatter between them. Flat, or in space — then dragging turns it, and
     * it keeps turning a little after letting go. When the arrangement
     * changes the dots glide to their new places.
     */
    interface Props {
        faces: PrintedFace[];
        /** Where each face goes: x, y per face, or x, y, z; null until there is one. */
        positions: Float32Array | null;
        dims: 2 | 3;
        /** Each face's colour, or null for the neutral grey. */
        colourOf: (face: PrintedFace) => string | null;
        /** The faces of the group the flipbook runs through, drawn larger. */
        picked: (face: PrintedFace) => boolean;
        /** The face the flipbook shows. */
        current: string | null;
        onPick: (face: PrintedFace) => void;
        onHover: (hover: FieldHover | null) => void;
    }

    let { faces, positions, dims, colourOf, picked, current, onPick, onHover }: Props = $props();

    const PAD = 12;
    /** How far the pointer may be from a dot and still be on it. */
    const REACH = 9;
    /** How long the dots take to glide to a new arrangement. */
    const GLIDE_MS = 900;
    /** Radians turned per pixel dragged. */
    const TURN = 0.008;
    /** What is left of the spin each frame after letting go. */
    const FRICTION = 0.93;
    /** A press that moves less than this is a click, not a drag. */
    const CLICK_PX = 4;
    /** The view a space starts from: turned a little, so it reads as one. */
    const START: View = { yaw: 0.5, pitch: -0.35 };

    let width = $state(0);
    let height = $state(0);
    let canvas = $state<HTMLCanvasElement>();
    let cutsVersion = $state(0);
    let hovered = $state<number | null>(null);
    /** The positions drawn, x, y, z: the arrangement, or on the way to it. */
    let shown = $state.raw<Float32Array | null>(null);
    let view = $state<View>({ yaw: 0, pitch: 0 });

    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    const target = $derived(positions ? toSpace(positions, faces.length) : null);
    const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // A space starts turned a little; a flat map is seen straight on.
    $effect(() => {
        const space = dims === 3;
        untrack(() => {
            stopSpin();
            view = space ? { ...START } : { yaw: 0, pitch: 0 };
        });
    });

    // Glide from where the dots are to where they go.
    let glide = 0;
    $effect(() => {
        const to = target;
        const from = untrack(() => shown);
        cancelAnimationFrame(glide);
        if (!to || !from || from.length !== to.length || still()) {
            shown = to;
            return;
        }
        if (from === to) return;
        const start = performance.now();
        const step = (now: number) => {
            const t = Math.min(1, (now - start) / GLIDE_MS);
            const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
            const next = new Float32Array(to.length);
            for (let i = 0; i < to.length; i++) next[i] = from[i] + (to[i] - from[i]) * e;
            shown = t < 1 ? next : to;
            if (t < 1) glide = requestAnimationFrame(step);
        };
        glide = requestAnimationFrame(step);
        return () => cancelAnimationFrame(glide);
    });

    /** The frame comes from where the dots go, so it holds still while they glide. */
    const fit = $derived.by(() => {
        const to = target;
        if (!to || !faces.length || width <= 0 || height <= 0) return null;
        return dims === 3
            ? fitSpace(to, faces.length, width, height, PAD)
            : fitFlat(to, faces.length, width, height, PAD);
    });
    const radius = $derived(
        Math.max(1.3, Math.min(3, 0.3 * Math.sqrt((width * height) / Math.max(1, faces.length))))
    );
    const currentIndex = $derived(current ? faces.findIndex((f) => f.uuid === current) : -1);

    $effect(() => {
        const at = currentIndex;
        if (at >= 0) wantCut(faces[at], 'small', 900);
    });

    // Where each dot landed in the last frame drawn, for the pointer.
    let screenX = new Float32Array(0);
    let screenY = new Float32Array(0);
    let screenDepth = new Float32Array(0);

    $effect(() => {
        void cutsVersion;
        void themeStore.theme;
        const target = canvas;
        const f = fit;
        const at = shown;
        const turn = view;
        const over = hovered;
        const focus = currentIndex;
        if (!target || width <= 0 || height <= 0) return;
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        if (!f || !at || at.length !== faces.length * 3) return;
        const n = faces.length;
        const c = chartColors();
        const neutral = otherColor();
        const peak = peakColor('photos');
        const space = dims === 3;

        screenX = new Float32Array(n);
        screenY = new Float32Array(n);
        screenDepth = new Float32Array(n);
        const grow = new Float32Array(n);
        let near = -Infinity;
        let far = Infinity;
        for (let i = 0; i < n; i++) {
            const p = project(at[i * 3], at[i * 3 + 1], at[i * 3 + 2], turn, f);
            // A stray far out sits on the edge rather than off the map.
            screenX[i] = Math.min(width - 3, Math.max(3, p.x));
            screenY[i] = Math.min(height - 3, Math.max(3, p.y));
            screenDepth[i] = p.depth;
            grow[i] = p.grow;
            near = Math.max(near, p.depth);
            far = Math.min(far, p.depth);
        }
        const colours = faces.map((face) => colourOf(face));
        const lifted = faces.map((face) => picked(face));
        // Flat: the grey first, the colours over it, the group picked on top.
        // In space: the far first, so the near cover them, the far paler.
        const order = Array.from({ length: n }, (_, i) => i);
        if (space) order.sort((a, b) => screenDepth[a] - screenDepth[b]);
        else {
            const layer = (i: number) => (lifted[i] ? 2 : colours[i] ? 1 : 0);
            order.sort((a, b) => layer(a) - layer(b));
        }
        const span = near - far || 1;
        for (const i of order) {
            const closeness = space ? (screenDepth[i] - far) / span : 1;
            const fade = space ? 0.3 + 0.7 * closeness : 1;
            const r = radius * grow[i] * (lifted[i] ? 1.6 : 1);
            context.globalAlpha = (lifted[i] ? 1 : colours[i] ? 0.85 : space ? 0.6 : 0.45) * fade;
            context.fillStyle = colours[i] ?? (lifted[i] ? peak : neutral);
            context.beginPath();
            context.arc(screenX[i], screenY[i], r, 0, Math.PI * 2);
            context.fill();
        }
        context.globalAlpha = 1;
        if (over != null && over < n) {
            context.strokeStyle = c.ink;
            context.lineWidth = 1.5;
            context.beginPath();
            context.arc(screenX[over], screenY[over], radius * grow[over] * 2.4, 0, Math.PI * 2);
            context.stroke();
        }
        if (focus >= 0) {
            // The face the flipbook shows, lifted out of the cloud where it sits.
            const r = 20;
            const cx = Math.min(width - r - 2, Math.max(r + 2, screenX[focus]));
            const cy = Math.min(height - r - 2, Math.max(r + 2, screenY[focus]));
            const uuid = faces[focus].uuid;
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

    /** The dot under the pointer: of those within reach, the nearest, the one in front on a tie. */
    function find(event: MouseEvent): number {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const px = event.clientX - box.left;
        const py = event.clientY - box.top;
        let best = -1;
        let bestScore = Infinity;
        for (let i = 0; i < screenX.length; i++) {
            const distance = Math.hypot(screenX[i] - px, screenY[i] - py);
            if (distance > REACH) continue;
            const score = distance - screenDepth[i] * 0.001;
            if (score < bestScore) {
                bestScore = score;
                best = i;
            }
        }
        return best;
    }

    function hover(event: PointerEvent) {
        const i = find(event);
        hovered = i < 0 ? null : i;
        if (i < 0) {
            onHover(null);
            return;
        }
        const face = faces[i];
        onHover({
            face,
            taken: face.taken,
            text: face.person ?? (face.personFaces < 2 ? 'Seen once' : 'Not named'),
            clientX: event.clientX,
            clientY: event.clientY,
        });
    }

    // --- Turning the space ------------------------------------------------------

    let drag: { x: number; y: number; moved: number; at: number } | null = null;
    let spin = { yaw: 0, pitch: 0 };
    let spinning = 0;

    function stopSpin() {
        cancelAnimationFrame(spinning);
        spinning = 0;
        spin = { yaw: 0, pitch: 0 };
    }

    function turnBy(yaw: number, pitch: number) {
        view = {
            yaw: view.yaw + yaw,
            pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, view.pitch + pitch)),
        };
    }

    function down(event: PointerEvent) {
        stopSpin();
        drag = { x: event.clientX, y: event.clientY, moved: 0, at: performance.now() };
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    }

    function move(event: PointerEvent) {
        if (!drag) {
            hover(event);
            return;
        }
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        const now = performance.now();
        const elapsed = Math.max(1, now - drag.at);
        drag.moved += Math.hypot(dx, dy);
        drag.x = event.clientX;
        drag.y = event.clientY;
        drag.at = now;
        if (dims !== 3 || drag.moved < CLICK_PX) return;
        hovered = null;
        onHover(null);
        turnBy(dx * TURN, -dy * TURN);
        // Radians per frame, to keep turning at the speed of the hand.
        spin = { yaw: ((dx * TURN) / elapsed) * 16, pitch: ((-dy * TURN) / elapsed) * 16 };
    }

    function up(event: PointerEvent) {
        const turned = !!drag && dims === 3 && drag.moved >= CLICK_PX;
        drag = null;
        if (!turned) {
            const i = find(event);
            if (i >= 0) onPick(faces[i]);
            return;
        }
        if (still()) return;
        const coast = () => {
            spin = { yaw: spin.yaw * FRICTION, pitch: spin.pitch * FRICTION };
            if (Math.abs(spin.yaw) + Math.abs(spin.pitch) < 0.0005) {
                spinning = 0;
                return;
            }
            turnBy(spin.yaw, spin.pitch);
            spinning = requestAnimationFrame(coast);
        };
        spinning = requestAnimationFrame(coast);
    }

    onDestroy(stopSpin);
</script>

<div class="map" bind:clientWidth={width} bind:clientHeight={height}>
    <canvas
        bind:this={canvas}
        class:pointing={hovered != null}
        class:turnable={dims === 3}
        style:width="{width}px"
        style:height="{height}px"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={() => (drag = null)}
        onpointerleave={() => {
            if (drag) return;
            hovered = null;
            onHover(null);
        }}
        ondblclick={() => {
            if (dims !== 3) return;
            stopSpin();
            view = { ...START };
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
        touch-action: none;
    }

    canvas.turnable {
        cursor: grab;
    }

    canvas.turnable:active {
        cursor: grabbing;
    }

    canvas.pointing {
        cursor: pointer;
    }
</style>
