<script lang="ts">
    /** The artists played most over the days counted, passing one another as those days go by. */
    import { highest, RollingTally, type DayTallies } from '#lib/calendar/tally.ts';
    import { indicatorText } from '#lib/calendar/timelapse.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';
    import { ease, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        artists: DayTallies;
        firstMs: number;
        count: number;
        window: number;
        measure: Measure;
        frame: Frame;
    }

    let { artists, firstMs, count, window: counted, measure, frame }: Props = $props();

    const MOVE_MS = 220;
    const ROW_PX = 24;

    const tally = $derived(new RollingTally(artists, firstMs, counted, count));

    interface Bar {
        name: number;
        row: number;
        value: number;
        shown: number;
    }
    let bars: Bar[] = [];
    let size = 0;
    let scale = 0;

    function paint({ ctx, width, height, font, ink, muted, surface, fill, dark }: Pen, now: Frame) {
        if (size !== tally.totals.length) bars = [];
        size = tally.totals.length;
        tally.seek(Math.floor(now.index));
        const rows = Math.max(3, Math.floor(height / ROW_PX));
        const pitch = height / rows;
        const top = highest(tally.totals, rows);
        const rankOf = new Map(top.map((name, rank) => [name, rank]));
        for (const name of top) {
            if (!bars.some((bar) => bar.name === name)) {
                bars.push({ name, row: rows, value: tally.totals[name], shown: 0 });
            }
        }
        const { dt } = now;
        scale = ease(scale, top.length ? tally.totals[top[0]] : 0, dt, MOVE_MS);
        for (const bar of bars) {
            const rank = rankOf.get(bar.name);
            bar.row = ease(bar.row, rank ?? rows, dt, MOVE_MS);
            bar.value = ease(bar.value, tally.totals[bar.name], dt, MOVE_MS);
            bar.shown = ease(bar.shown, rank === undefined ? 0 : 1, dt, MOVE_MS);
        }
        bars = bars.filter((bar) => rankOf.has(bar.name) || bar.shown > 0.02);

        const bar = pitch - 5;
        // From the last to the first, each on its own ground: where two pass, the
        // one going up hides the other.
        bars.sort((a, b) => b.row - a.row);
        for (const { name, row, value, shown } of bars) {
            const y = row * pitch;
            ctx.globalAlpha = Math.min(1, shown * 3);
            ctx.fillStyle = surface;
            ctx.fillRect(0, y - 2, width, bar + 4);
            const w = scale > 0 ? Math.min(1, value / scale) * width : 0;
            ctx.globalAlpha = shown * (dark ? 0.38 : 0.62);
            ctx.fillStyle = fill('listening');
            ctx.beginPath();
            ctx.roundRect(0, y, Math.max(2, w), bar, [0, 4, 4, 0]);
            ctx.fill();
            ctx.globalAlpha = shown;
            const text = indicatorText('listened', value, measure);
            ctx.font = font(LABEL_PX);
            const room = width - ctx.measureText(text).width - 20;
            ctx.textAlign = 'right';
            ctx.fillStyle = w > width - 8 ? ink : muted;
            ctx.fillText(text, width - 6, y + bar / 2 + 0.5);
            ctx.textAlign = 'left';
            ctx.font = font(LABEL_PX, 600);
            ctx.fillStyle = ink;
            ctx.fillText(cut(ctx, artists.labels[name], room), 7, y + bar / 2 + 0.5);
        }
        ctx.globalAlpha = 1;
    }

    function cut(ctx: CanvasRenderingContext2D, text: string, room: number): string {
        if (ctx.measureText(text).width <= room) return text;
        let end = text.length;
        while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > room) end--;
        return `${text.slice(0, end)}…`;
    }
</script>

<BoardCanvas {frame} {paint} label="The artists played most over the days counted" />
