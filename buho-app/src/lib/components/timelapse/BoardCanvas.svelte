<script lang="ts" module>
    import type { ModuleId } from '#lib/data/modules.ts';

    /** What a chart of the dashboard paints with: its canvas, in CSS pixels, and the theme. */
    export interface Pen {
        ctx: CanvasRenderingContext2D;
        width: number;
        height: number;
        /** A font shorthand at `size` pixels, in the app's face. */
        font: (size: number, weight?: number) => string;
        ink: string;
        muted: string;
        grid: string;
        surface: string;
        dark: boolean;
        fill: (module: ModuleId) => string;
        peak: (module: ModuleId) => string;
    }

    /** The size of a chart's labels, `--text-label` in pixels. */
    export const LABEL_PX = 11.5;
</script>

<script lang="ts">
    /**
     * A chart of the dashboard, on a canvas: painted again at every frame of
     * the film, and whenever what `paint` reads changes.
     */
    import ChartTip from '#lib/components/calendar/ChartTip.svelte';
    import { DATA_MODULES } from '#lib/data/modules.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, fillColor, peakColor } from '#lib/visualizations/themeColors.ts';
    import type { Frame } from '#lib/visualizations/timelapseBoard.ts';

    interface Props {
        frame: Frame;
        /** What the picture shows, for assistive technology. */
        label: string;
        paint: (pen: Pen, frame: Frame) => void;
        /** What stands under the pointer, in words; null for nothing. */
        tip?: (x: number, y: number) => string | null;
        onPick?: (x: number, y: number) => void;
    }

    let { frame, label, paint, tip, onPick }: Props = $props();

    let canvas = $state<HTMLCanvasElement | null>(null);
    let width = $state(0);
    let height = $state(0);
    let pointer = $state<{ x: number; y: number } | null>(null);

    // Read once a theme: a style read at every frame, on every chart, shows.
    const colors = $derived.by(() => {
        void themeStore.theme;
        const of = (read: (module: ModuleId) => string) =>
            Object.fromEntries(DATA_MODULES.map(({ id }) => [id, read(id)])) as Record<
                ModuleId,
                string
            >;
        return { ...chartColors(), fill: of(fillColor), peak: of(peakColor) };
    });
    const face = $derived(canvas ? getComputedStyle(canvas).fontFamily : 'sans-serif');

    $effect(() => {
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx || width === 0 || height === 0) return;
        const dpr = window.devicePixelRatio || 1;
        const w = Math.round(width * dpr);
        const h = Math.round(height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.globalAlpha = 1;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const { fill, peak, ...roles } = colors;
        paint(
            {
                ...roles,
                ctx,
                width,
                height,
                font: (size, weight = 400) => `${weight} ${size}px ${face}`,
                dark: themeStore.theme === 'dark',
                fill: (module) => fill[module],
                peak: (module) => peak[module],
            },
            frame
        );
    });

    const text = $derived.by(() => {
        void frame;
        return pointer && tip ? tip(pointer.x, pointer.y) : null;
    });

    const place = (event: PointerEvent | MouseEvent) => ({ x: event.offsetX, y: event.offsetY });
</script>

<div class="plot" bind:clientWidth={width} bind:clientHeight={height}>
    <!-- What a click does here, the page's slider does too. -->
    <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
    <canvas
        bind:this={canvas}
        role="img"
        aria-label={label}
        class:pick={onPick}
        onpointermove={tip && ((event) => (pointer = place(event)))}
        onpointerleave={() => (pointer = null)}
        onclick={onPick &&
            ((event) => {
                // The pointer's own place: browsers round a click's, and the tip
                // would name one day and the click go to the one beside it.
                const { x, y } = pointer ?? place(event);
                onPick(x, y);
            })}
    ></canvas>
    {#if pointer && text}
        <div data-export-hide>
            <ChartTip x={pointer.x} y={pointer.y} {width} {text} />
        </div>
    {/if}
</div>

<style>
    .plot {
        position: relative;
        flex: 1;
        min-height: 0;
    }

    canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }

    .pick {
        cursor: pointer;
    }
</style>
