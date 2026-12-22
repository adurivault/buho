<script lang="ts">
    /**
     * Every day on one line that winds out from the first, a turn a year, so
     * the same season always lies the same way. A day's bar is as tall as what
     * it held of the module picked. A click takes the film to a day.
     */
    import type { DayAmount } from '#lib/data/queries/common.ts';
    import {
        indicatorName,
        indicatorText,
        type Indicator,
        type TimelapseWindow,
    } from '#lib/calendar/timelapse.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';
    import { DAY_MS, dayMs, formatDay, isoDay, monthName } from '#lib/utils/dates.ts';
    import {
        spiralAt,
        spiralDay,
        spiralGeometry,
        type Frame,
    } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        amounts: DayAmount[];
        indicator: Indicator;
        /** The first day it holds, and how many there are to the last. */
        first: string;
        count: number;
        /** The first day's place in the film. */
        offset: number;
        measure: Measure;
        frame: Frame;
        onSeek: (index: number) => void;
    }

    let { amounts, indicator, first, count, offset, measure, frame, onSeek }: Props = $props();

    /** Room for the months, beside the spiral and over it. */
    const MARGIN: [number, number] = [28, 15];
    /** The day whose figure fills the room between two turns, among a hundred: past it, bars are cut. */
    const FULL_AT = 0.98;

    /** Each day's figure, and the bar it makes, 0–1. */
    const days = $derived.by(() => {
        const firstMs = dayMs(first);
        const values = new Float64Array(count);
        for (const { date, value } of amounts) {
            const index = Math.round((dayMs(date) - firstMs) / DAY_MS);
            if (index >= 0 && index < count) values[index] = value;
        }
        const sorted = amounts.map(({ value }) => value).sort((a, b) => a - b);
        const full = sorted[Math.floor(FULL_AT * (sorted.length - 1))] || 1;
        const bars = values.map((value) => {
            const share = Math.min(1, value / full);
            return indicator.scale === 'sqrt' ? Math.sqrt(share) : share;
        });
        return { values, bars };
    });

    // The days played stay on a canvas of their own, which only ever gets the
    // new ones: a history of ten years is thousands of bars.
    let played: HTMLCanvasElement | null = null;
    let ghost: HTMLCanvasElement | null = null;
    let drawn = 0;
    let key = '';
    let bars: Float64Array | null = null;
    let size = { width: 0, height: 0 };

    function paint({ ctx, width, height, font, ink, muted, surface, fill, peak }: Pen, now: Frame) {
        size = { width, height };
        const g = spiralGeometry(first, count, width, height, MARGIN);
        const { module } = indicator;
        const pixels = ctx.canvas;
        const look = [pixels.width, pixels.height, peak(module), surface, first, count].join();
        const upTo = Math.max(0, Math.min(count, Math.floor(now.index) - offset + 1));

        const add = (target: HTMLCanvasElement, from: number, to: number) => {
            const layer = target.getContext('2d')!;
            layer.setTransform(pixels.width / width, 0, 0, pixels.height / height, 0, 0);
            for (let index = from; index < to; index++) {
                const share = days.bars[index];
                if (share <= 0) continue;
                const { angle, radius } = spiralAt(g, first, index);
                const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
                const tall = radius + Math.max(1, share * g.pitch * 0.9);
                layer.lineWidth = Math.max(0.8, (2 * Math.PI * radius) / 365 - 0.2);
                layer.strokeStyle = share > 0.6 ? peak(module) : fill(module);
                layer.beginPath();
                layer.moveTo(g.cx + cos * radius, g.cy + sin * radius);
                layer.lineTo(g.cx + cos * tall, g.cy + sin * tall);
                layer.stroke();
            }
        };
        if (key !== look || bars !== days.bars || !played || !ghost) {
            const blank = () => {
                const canvas = document.createElement('canvas');
                canvas.width = pixels.width;
                canvas.height = pixels.height;
                return canvas;
            };
            ghost = blank();
            played = blank();
            add(ghost, 0, count);
            drawn = 0;
            key = look;
            bars = days.bars;
        }
        if (upTo < drawn) {
            const layer = played.getContext('2d')!;
            layer.setTransform(1, 0, 0, 1, 0, 0);
            layer.clearRect(0, 0, played.width, played.height);
            drawn = 0;
        }
        add(played, drawn, upTo);
        drawn = upTo;

        ctx.globalAlpha = 0.16;
        ctx.drawImage(ghost, 0, 0, width, height);
        ctx.globalAlpha = 1;
        ctx.drawImage(played, 0, 0, width, height);

        // Each season's first month, where its days start.
        ctx.font = font(LABEL_PX);
        ctx.fillStyle = muted;
        const outer = Math.min(width / 2 - MARGIN[0], height / 2 - MARGIN[1]);
        [0, 3, 6, 9].forEach((month, quarter) => {
            const angle = (quarter / 4) * 2 * Math.PI - Math.PI / 2;
            ctx.textAlign = quarter === 1 ? 'left' : quarter === 3 ? 'right' : 'center';
            const r = outer + (quarter % 2 ? 4 : 8);
            ctx.fillText(monthName(month), g.cx + Math.cos(angle) * r, g.cy + Math.sin(angle) * r);
        });
        // The film is before the first day recorded, or past the last.
        const at = Math.max(0, Math.min(now.index - offset, count - 1));

        const { angle, radius } = spiralAt(g, first, at);
        ctx.beginPath();
        ctx.arc(
            g.cx + Math.cos(angle) * radius,
            g.cy + Math.sin(angle) * radius,
            3.5,
            0,
            2 * Math.PI
        );
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = surface;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.font = font(LABEL_PX, 700);
        ctx.fillStyle = ink;
        ctx.fillText(isoDay(dayMs(first) + Math.floor(at) * DAY_MS).slice(0, 4), g.cx, g.cy + 0.5);
    }

    const dayUnder = (x: number, y: number) =>
        spiralDay(
            spiralGeometry(first, count, size.width, size.height, MARGIN),
            first,
            count,
            x,
            y
        );

    function tip(x: number, y: number): string | null {
        const index = dayUnder(x, y);
        if (index === null) return null;
        const value = days.values[index];
        const over = { measure, window: 7 as TimelapseWindow };
        return `${formatDay(isoDay(dayMs(first) + index * DAY_MS))}\n${indicatorText(indicator.id, value, measure)} ${indicatorName(indicator.id, value, over)}`;
    }

    function pick(x: number, y: number) {
        const index = dayUnder(x, y);
        if (index !== null) onSeek(index + offset);
    }
</script>

<BoardCanvas
    {frame}
    {paint}
    {tip}
    onPick={pick}
    label="Every day on a spiral, a turn a year, its bar as tall as its figure"
/>
