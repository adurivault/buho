<script lang="ts">
    /**
     * Two figures against each other, the pair the reader picks: the history as
     * one line that wanders between them, its last two years standing out.
     */
    import type { IndicatorSeries } from '#lib/calendar/timelapse.ts';
    import { indicatorText } from '#lib/calendar/timelapse.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';
    import type { Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        x: IndicatorSeries;
        y: IndicatorSeries;
        measure: Measure;
        frame: Frame;
    }

    let { x, y, measure, frame }: Props = $props();

    /** The days that stand out behind the head, and the steps they fade in. */
    const TAIL_DAYS = 730;
    const TAIL_STEPS = 24;

    const span = (series: IndicatorSeries) => series.top - series.low || 1;

    function paint({ ctx, width, height, font, ink, muted, grid, surface, peak }: Pen, now: Frame) {
        const left = 6;
        const right = width - 6;
        const top = 7;
        const bottom = height - 26;
        const xOf = (value: number) => left + ((value - x.low) / span(x)) * (right - left);
        const yOf = (value: number) => bottom - ((value - y.low) / span(y)) * (bottom - top);

        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.strokeRect(left - 5.5, top - 6.5, right - left + 11, bottom - top + 13);
        ctx.font = font(LABEL_PX);
        ctx.fillStyle = muted;
        ctx.textAlign = 'left';
        ctx.fillText(indicatorText(x.id, x.low, measure), left - 5, height - 9);
        ctx.textAlign = 'right';
        ctx.fillText(indicatorText(x.id, x.top, measure), right + 5, height - 9);
        ctx.textAlign = 'left';
        ctx.fillText(indicatorText(y.id, y.top, measure), left, top + 4);
        ctx.fillText(indicatorText(y.id, y.low, measure), left, bottom - 3);

        const last = Math.floor(now.index);
        /** The line over days `from` to `to`, broken where either figure is unknown. */
        const trace = (from: number, to: number) => {
            ctx.beginPath();
            let on = false;
            for (let day = Math.max(0, from); day <= to; day++) {
                const [a, b] = [x.values[day], y.values[day]];
                if (a === null || b === null || a === undefined || b === undefined) {
                    on = false;
                    continue;
                }
                if (on) ctx.lineTo(xOf(a), yOf(b));
                else ctx.moveTo(xOf(a), yOf(b));
                on = true;
            }
            ctx.stroke();
        };
        ctx.lineJoin = 'round';
        ctx.lineWidth = 1;
        ctx.strokeStyle = muted;
        ctx.globalAlpha = 0.28;
        trace(0, last - TAIL_DAYS);
        ctx.strokeStyle = peak(y.module);
        const step = TAIL_DAYS / TAIL_STEPS;
        for (let k = 0; k < TAIL_STEPS; k++) {
            const share = (k + 1) / TAIL_STEPS;
            ctx.globalAlpha = 0.25 + 0.75 * share * share;
            ctx.lineWidth = 1 + 1.2 * share;
            const to = last - TAIL_DAYS + (k + 1) * step;
            trace(Math.floor(to - step), Math.floor(to));
        }
        ctx.globalAlpha = 1;

        const [a, b] = [x.values[last], y.values[last]];
        if (a === null || b === null || a === undefined || b === undefined) {
            if (!x.values.some((value, day) => value !== null && y.values[day] !== null)) {
                ctx.textAlign = 'center';
                ctx.fillStyle = muted;
                ctx.fillText('Never recorded together', width / 2, height / 2);
            }
            return;
        }
        ctx.beginPath();
        ctx.arc(xOf(a), yOf(b), 5, 0, 2 * Math.PI);
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = surface;
        ctx.stroke();
    }
</script>

<BoardCanvas {frame} {paint} label="Two figures against each other, over the whole history" />
