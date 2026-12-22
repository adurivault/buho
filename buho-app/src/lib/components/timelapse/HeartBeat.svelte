<script lang="ts">
    /**
     * A heart that beats at the resting rate of the days counted, second for
     * second, over the average rate of each hour of the day.
     */
    import { RollingTally, type DayTallies } from '#lib/calendar/tally.ts';
    import { indicatorText, type IndicatorSeries } from '#lib/calendar/timelapse.ts';
    import { ease, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        /** Average heart rate of each hour of each day. */
        hours: DayTallies;
        resting: IndicatorSeries | undefined;
        firstMs: number;
        count: number;
        window: number;
        frame: Frame;
    }

    let { hours, resting, firstMs, count, window: counted, frame }: Props = $props();

    const EASE_MS = 300;
    /** A figure too much for the axis is one hour in fifty. */
    const TRIM = 0.02;

    const tally = $derived(new RollingTally(hours, firstMs, counted, count, 24));
    const range = $derived.by(() => {
        const sorted = Array.from(hours.value).sort((a, b) => a - b);
        const at = (share: number) => sorted[Math.round(share * (sorted.length - 1))] ?? 0;
        return { low: at(TRIM), high: at(1 - 2 * TRIM) };
    });

    const drawn = new Float64Array(24);
    let phase = 0;

    /** How far a beat swells the heart at `phase` of it: once, then again, less. */
    const beat = (at: number) =>
        Math.exp(-(((at - 0.1) / 0.06) ** 2)) + 0.55 * Math.exp(-(((at - 0.32) / 0.07) ** 2));

    function heart(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
        ctx.beginPath();
        ctx.moveTo(x, y + size * 0.42);
        ctx.bezierCurveTo(
            x - size * 0.75,
            y - size * 0.05,
            x - size * 0.42,
            y - size * 0.62,
            x,
            y - size * 0.2
        );
        ctx.bezierCurveTo(
            x + size * 0.42,
            y - size * 0.62,
            x + size * 0.75,
            y - size * 0.05,
            x,
            y + size * 0.42
        );
        ctx.closePath();
    }

    function paint(
        { ctx, width, height, font, ink, muted, grid, surface, fill, peak }: Pen,
        now: Frame
    ) {
        const day = Math.floor(now.index);
        tally.seek(day);
        const bpm = resting?.values[day] ?? null;
        if (bpm !== null && now.dt < 1000) phase = (phase + (now.dt * bpm) / 60_000) % 1;

        const size = Math.min(52, height * 0.26, width * 0.26);
        const x = size * 0.62;
        const y = size * 0.62;
        const swell = bpm === null ? 0 : beat(phase);
        ctx.globalAlpha = bpm === null ? 0.25 : 0.25 * swell;
        ctx.fillStyle = fill('health');
        heart(ctx, x, y, size * (1.05 + 0.3 * swell));
        ctx.fill();
        ctx.globalAlpha = bpm === null ? 0.3 : 1;
        ctx.fillStyle = peak('health');
        heart(ctx, x, y, size * (0.86 + 0.14 * swell));
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.textAlign = 'left';
        ctx.fillStyle = ink;
        ctx.font = font(22, 700);
        ctx.fillText(indicatorText('restingRate', bpm, 'minutes'), size * 1.4, y - 5);
        ctx.font = font(LABEL_PX);
        ctx.fillStyle = muted;
        ctx.fillText('at rest', size * 1.4, y + 13);

        const top = size * 1.24 + 20;
        const bottom = height - 18;
        const { low, high } = range;
        const xOf = (hour: number) => ((hour + 0.5) / 24) * width;
        const yOf = (value: number) =>
            bottom - Math.max(0, Math.min(1, (value - low) / (high - low || 1))) * (bottom - top);
        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, bottom + 0.5);
        ctx.lineTo(width, bottom + 0.5);
        ctx.stroke();
        ctx.textAlign = 'center';
        for (const hour of [0, 6, 12, 18]) {
            ctx.fillText(String(hour), Math.max(4, (hour / 24) * width), height - 6);
        }

        const known: number[] = [];
        for (let hour = 0; hour < 24; hour++) {
            const held = tally.days[hour];
            if (held === 0) {
                drawn[hour] = 0;
                continue;
            }
            const mean = tally.totals[hour] / held;
            drawn[hour] = drawn[hour] ? ease(drawn[hour], mean, now.dt, EASE_MS) : mean;
            known.push(hour);
        }
        if (known.length < 2) return;
        ctx.beginPath();
        known.forEach((hour, k) =>
            k ? ctx.lineTo(xOf(hour), yOf(drawn[hour])) : ctx.moveTo(xOf(hour), yOf(drawn[hour]))
        );
        ctx.strokeStyle = peak('health');
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.lineTo(xOf(known[known.length - 1]), bottom);
        ctx.lineTo(xOf(known[0]), bottom);
        ctx.closePath();
        ctx.fillStyle = fill('health');
        ctx.globalAlpha = 0.28;
        ctx.fill();
        ctx.globalAlpha = 1;

        // The calmest and the fastest hour, named on the line.
        const calm = known.reduce((a, b) => (drawn[b] < drawn[a] ? b : a));
        const fast = known.reduce((a, b) => (drawn[b] > drawn[a] ? b : a));
        ctx.font = font(LABEL_PX, 600);
        for (const [hour, side] of [
            [calm, 1],
            [fast, -1],
        ]) {
            const px = xOf(hour);
            const py = yOf(drawn[hour]);
            ctx.beginPath();
            ctx.arc(px, py, 3, 0, 2 * Math.PI);
            ctx.fillStyle = peak('health');
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = surface;
            ctx.stroke();
            ctx.fillStyle = ink;
            const text = Math.round(drawn[hour]).toLocaleString();
            const under = side > 0 && py + 12 < bottom - 4;
            ctx.fillText(text, Math.max(10, Math.min(width - 10, px)), under ? py + 12 : py - 11);
        }
    }
</script>

<BoardCanvas {frame} {paint} label="Resting heart rate, and the average of each hour of the day" />
