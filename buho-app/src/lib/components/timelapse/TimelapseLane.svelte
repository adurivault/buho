<script lang="ts">
    /**
     * One module's lane on the timelapse: the picked indicator's curve over the
     * whole history, solid up to the playhead and faint past it, with a dot on
     * the figure being printed and the days it counts shaded behind it.
     */
    import { SINCE_START } from '#lib/calendar/tally.ts';
    import {
        heightOf,
        type IndicatorSeries,
        type TimelapseWindow,
    } from '#lib/calendar/timelapse.ts';
    import { fillColor, peakColor, vizColors } from '#lib/visualizations/themeColors.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';

    interface Props {
        series: IndicatorSeries;
        window: TimelapseWindow;
        /** The playhead, in days since the first one; between two days while it plays. */
        at: number;
        /** Each new year, as a share of the history. */
        years: { year: number; share: number }[];
    }

    let { series, window: counted, at, years }: Props = $props();

    const DOT_RADIUS = 3;
    /** Room around the curve on every side, so the dot is never cut. */
    const PAD = DOT_RADIUS + 1.5;

    let width = $state(0);
    let height = $state(0);
    let canvas = $state<HTMLCanvasElement | null>(null);

    const count = $derived(series.values.length);
    const xOf = (day: number) => ((day + 0.5) / count) * width;
    const yOf = (value: number) =>
        height - PAD - heightOf(series, value, counted) * (height - 2 * PAD);

    const colors = $derived.by(() => {
        void themeStore.theme;
        return {
            ...vizColors(),
            fill: fillColor(series.module),
            peak: peakColor(series.module),
        };
    });

    /** The curve and the area under it, a piece for each stretch with a figure. */
    const shape = $derived.by(() => {
        if (typeof Path2D === 'undefined' || width === 0 || height === 0) return null;
        const line = new Path2D();
        const area = new Path2D();
        let from = -1;
        series.values.forEach((value, day) => {
            if (value === null) return;
            const x = xOf(day);
            const y = yOf(value);
            if (from < 0) {
                from = day;
                line.moveTo(x, y);
                area.moveTo(x, height);
            } else {
                line.lineTo(x, y);
            }
            area.lineTo(x, y);
            if (day + 1 === count || series.values[day + 1] === null) {
                area.lineTo(x, height);
                area.closePath();
                from = -1;
            }
        });
        return { line, area };
    });

    /** The figure under the playhead, on the straight line the curve draws between two days. */
    function valueAt(day: number): number | null {
        const before = series.values[Math.floor(day)] ?? null;
        const after = series.values[Math.ceil(day)] ?? null;
        if (before === null || after === null) return before;
        return before + (after - before) * (day - Math.floor(day));
    }

    function draw() {
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx || !shape) return;
        const dpr = window.devicePixelRatio || 1;
        const w = Math.round((width + 2 * PAD) * dpr);
        const h = Math.round(height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        // The canvas reaches past the lane at both ends: 0 is still the lane's edge.
        ctx.setTransform(dpr, 0, 0, dpr, PAD * dpr, 0);
        ctx.clearRect(-PAD, 0, width + 2 * PAD, height);
        ctx.globalAlpha = 1;

        const { border, foreground, background, fill, peak } = colors;
        const head = xOf(at);

        ctx.fillStyle = border;
        for (const { share } of years) ctx.fillRect(Math.round(share * width), 0, 1, height);

        if (counted !== SINCE_START) {
            const span = Math.min(head, (counted / count) * width);
            ctx.globalAlpha = 0.09;
            ctx.fillStyle = foreground;
            ctx.fillRect(head - span, 0, span, height);
        }

        ctx.globalAlpha = 0.22;
        ctx.fillStyle = fill;
        ctx.fill(shape.area);

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, head, height);
        ctx.clip();
        ctx.globalAlpha = 0.65;
        ctx.fill(shape.area);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = peak;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.stroke(shape.line);
        ctx.restore();

        const value = valueAt(at);
        if (value === null) return;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(head, yOf(value), DOT_RADIUS, 0, 2 * Math.PI);
        ctx.fillStyle = peak;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = background;
        ctx.stroke();
    }

    $effect(draw);
</script>

<div class="lane" style:--pad="{PAD}px" bind:clientWidth={width} bind:clientHeight={height}>
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
</div>

<style>
    .lane {
        position: relative;
        width: 100%;
        height: 100%;
        background: color-mix(in srgb, hsl(var(--secondary)) 45%, transparent);
    }

    canvas {
        position: absolute;
        top: 0;
        left: calc(-1 * var(--pad));
        width: calc(100% + 2 * var(--pad));
        height: 100%;
    }
</style>
