<script lang="ts">
    import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
    import type { FaceMeasure } from '#lib/photos/faceMeasures.ts';
    import { indexAt } from '#lib/photos/flipbook.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, fillColor, peakColor } from '#lib/visualizations/themeColors.ts';

    /**
     * The flipbook's slider, drawn as the faces it runs through: one bar per
     * face, in their order, as tall as the measure they are ordered by — a
     * head turned left below the line, right above it. Sorted, the bars make
     * the measure's whole spread at a glance, its extremes at the two ends.
     * Dragging along it, or the arrow keys, moves the flipbook.
     */
    interface Props {
        faces: FlipFace[];
        index: number;
        measure: FaceMeasure;
        onIndex: (index: number) => void;
    }

    let { faces, index, measure, onIndex }: Props = $props();

    const HEIGHT = 54;

    let width = $state(0);
    let base = $state<HTMLCanvasElement>();
    let overlay = $state<HTMLCanvasElement>();
    let dragging = false;

    const values = $derived(faces.map((face) => measure.get(face)));
    /**
     * The scale: the bars of the few most extreme faces are cut at the top
     * rather than let them flatten everyone else's.
     */
    const scale = $derived.by(() => {
        const known = values.filter((v): v is number => v != null && Number.isFinite(v));
        if (!known.length) return { lo: 0, hi: 1 };
        const sorted = (measure.signed ? known.map(Math.abs) : known).sort((a, b) => a - b);
        const at = (q: number) =>
            sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
        if (measure.signed) return { lo: 0, hi: Math.max(1e-6, at(0.98)) };
        const lo = at(0);
        return { lo, hi: Math.max(lo + 1e-6, at(0.99)) };
    });

    const colors = $derived.by(() => {
        void themeStore.theme;
        return { ...chartColors(), fill: fillColor('photos'), peak: peakColor('photos') };
    });

    function setup(target: HTMLCanvasElement) {
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(HEIGHT * ratio);
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, HEIGHT);
        return context;
    }

    /** A bar's top and height, in pixels, for a value. */
    function bar(value: number) {
        const { lo, hi } = scale;
        if (measure.signed) {
            const half = HEIGHT / 2 - 1;
            const h = Math.max(1, Math.min(1, Math.abs(value) / hi) * half);
            return value >= 0 ? { y: HEIGHT / 2 - h, h } : { y: HEIGHT / 2, h };
        }
        const share = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
        const h = Math.max(1, 2 + share * (HEIGHT - 3));
        return { y: HEIGHT - h, h };
    }

    $effect(() => {
        const target = base;
        const n = faces.length;
        const c = colors;
        void scale;
        if (!target || width <= 0 || !n) return;
        const context = setup(target);
        const step = width / n;
        const gap = step > 3 ? 1 : 0;
        context.fillStyle = c.fill;
        values.forEach((value, i) => {
            if (value == null || !Number.isFinite(value)) return;
            const { y, h } = bar(value);
            context.fillRect(i * step, y, Math.max(0.6, step - gap), h);
        });
        context.fillStyle = c.axis;
        if (measure.signed) context.fillRect(0, HEIGHT / 2 - 0.5, width, 1);
        else context.fillRect(0, HEIGHT - 1, width, 1);
    });

    $effect(() => {
        const target = overlay;
        const n = faces.length;
        const at = index;
        const c = colors;
        void scale;
        if (!target || width <= 0 || !n) return;
        const context = setup(target);
        const step = width / n;
        const w = Math.max(3, step);
        const x = Math.min(width - w, Math.max(0, at * step + step / 2 - w / 2));
        context.fillStyle = c.ink;
        context.globalAlpha = 0.25;
        context.fillRect(x + w / 2 - 0.5, 0, 1, HEIGHT);
        context.globalAlpha = 1;
        const value = values[at];
        context.fillStyle = c.peak;
        if (value != null && Number.isFinite(value)) {
            const { y, h } = bar(value);
            context.fillRect(x, y, w, h);
        }
    });

    function point(event: PointerEvent) {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        return indexAt(event.clientX - box.left, box.width, faces.length);
    }

    function keys(event: KeyboardEvent) {
        const last = faces.length - 1;
        const moves: Record<string, number> = {
            ArrowLeft: index - 1,
            ArrowDown: index - 1,
            ArrowRight: index + 1,
            ArrowUp: index + 1,
            PageDown: index - 10,
            PageUp: index + 10,
            Home: 0,
            End: last,
        };
        if (!(event.key in moves)) return;
        event.preventDefault();
        onIndex(Math.max(0, Math.min(last, moves[event.key])));
    }

    /** The two ends, in words: the measure's lowest and highest face. */
    const ends = $derived.by(() => {
        const known = values.filter((v): v is number => v != null && Number.isFinite(v));
        if (!known.length) return null;
        const first = measure.format(known[0]);
        const last = measure.format(known[known.length - 1]);
        // An angle says its own side; anything else gets its end's word.
        return measure.signed
            ? { first, last }
            : { first: `${measure.low} · ${first}`, last: `${last} · ${measure.high}` };
    });
    const current = $derived(values[index]);
</script>

<div class="scrub">
    <div
        class="plot"
        bind:clientWidth={width}
        style:height="{HEIGHT}px"
        role="slider"
        tabindex="0"
        aria-label="Which face, ordered by {measure.label.toLowerCase()}"
        aria-valuemin={1}
        aria-valuemax={faces.length}
        aria-valuenow={index + 1}
        aria-valuetext={current != null ? measure.format(current) : undefined}
        onkeydown={keys}
        onpointerdown={(event) => {
            dragging = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            onIndex(point(event));
        }}
        onpointermove={(event) => {
            if (dragging) onIndex(point(event));
        }}
        onpointerup={() => (dragging = false)}
        onpointercancel={() => (dragging = false)}
    >
        <canvas bind:this={base} style:width="{width}px" style:height="{HEIGHT}px"></canvas>
        <canvas bind:this={overlay} style:width="{width}px" style:height="{HEIGHT}px"></canvas>
    </div>
    {#if ends}
        <div class="ends">
            <span>{ends.first}</span>
            <span class="now">
                {(index + 1).toLocaleString()} / {faces.length.toLocaleString()}
                {#if current != null}· <strong>{measure.format(current)}</strong>{/if}
            </span>
            <span>{ends.last}</span>
        </div>
    {/if}
</div>

<style>
    .scrub {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
    }

    .plot {
        position: relative;
        cursor: ew-resize;
        touch-action: none;
        border-radius: 4px;
    }

    .plot:focus-visible {
        outline: 2px solid var(--module-peak);
        outline-offset: 2px;
    }

    canvas {
        position: absolute;
        inset: 0;
        display: block;
    }

    .ends {
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        font-size: 0.68rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }

    .now {
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .now strong {
        color: hsl(var(--foreground));
        font-weight: 600;
    }
</style>
