<script lang="ts">
    /**
     * The hours of the day round a clock face, midnight at the top: a ring for
     * each module, swelling at the hours that held the most of it over the days
     * counted. Each ring is drawn to its own highest hour, so what shows is
     * when, not how much.
     */
    import { curveCardinalClosed, lineRadial } from 'd3';
    import { CALENDAR_ORDER } from '#lib/calendar/figures.ts';
    import { RollingTally, type DayTallies } from '#lib/calendar/tally.ts';
    import { indicatorText, type IndicatorId } from '#lib/calendar/timelapse.ts';
    import { moduleById, type ModuleId } from '#lib/data/modules.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';
    import { hourLabel } from '#lib/utils/dates.ts';
    import { plural } from '#lib/utils/format.ts';
    import { ease, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        hours: Partial<Record<ModuleId, DayTallies>>;
        firstMs: number;
        count: number;
        window: number;
        measure: Measure;
        frame: Frame;
    }

    let { hours, firstMs, count, window: counted, measure, frame }: Props = $props();

    const EASE_MS = 260;
    /** Room round the dial for its hours. */
    const MARGIN = 16;
    /** How far a ring's highest hour reaches, in rings: over the next one's foot. */
    const REACH = 1.4;

    const rings = $derived(
        CALENDAR_ORDER.flatMap((module) => {
            const rows = hours[module];
            if (!rows || rows.day.length === 0) return [];
            return [{ module, tally: new RollingTally(rows, firstMs, counted, count, 24) }];
        })
    );
    /** Each ring's hours as drawn, 0–1. */
    let shapes: Partial<Record<ModuleId, Float64Array>> = {};

    function layout(width: number, height: number) {
        const outer = Math.min(width, height) / 2 - MARGIN;
        const inner = outer * 0.2;
        return {
            cx: width / 2,
            cy: height / 2,
            inner,
            outer,
            step: (outer - inner) / (rings.length + REACH - 1),
        };
    }
    let size = { width: 0, height: 0 };

    function paint(
        { ctx, width, height, font, muted, grid, surface, fill, peak }: Pen,
        now: Frame
    ) {
        size = { width, height };
        const { cx, cy, inner, outer, step } = layout(width, height);
        ctx.save();
        ctx.translate(cx, cy);

        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        for (let hour = 0; hour < 24; hour += 3) {
            const angle = (hour / 24) * 2 * Math.PI - Math.PI / 2;
            ctx.beginPath();
            ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
            ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
            ctx.stroke();
        }
        ctx.fillStyle = muted;
        ctx.font = font(LABEL_PX);
        ctx.textAlign = 'center';
        for (const hour of [0, 6, 12, 18]) {
            const angle = (hour / 24) * 2 * Math.PI - Math.PI / 2;
            const r = outer + 9;
            ctx.fillText(String(hour), Math.cos(angle) * r, Math.sin(angle) * r);
        }

        // From the rim in, so each ring's crests stand over the next one's foot.
        for (let k = rings.length - 1; k >= 0; k--) {
            const { module, tally } = rings[k];
            tally.seek(Math.floor(now.index));
            const shape = (shapes[module] ??= new Float64Array(24));
            const top = tally.totals.reduce((max, value) => Math.max(max, value), 0);
            for (let hour = 0; hour < 24; hour++) {
                const share = top > 0 ? tally.totals[hour] / top : 0;
                shape[hour] = ease(shape[hour], share, now.dt, EASE_MS);
            }
            const foot = inner + k * step;
            const line = lineRadial<number>()
                .angle((_, hour) => ((hour + 0.5) / 24) * 2 * Math.PI)
                .radius((share) => foot + Math.max(0, share) * step * REACH)
                .curve(curveCardinalClosed.tension(0.35))
                .context(ctx);
            const silent = top === 0;
            ctx.beginPath();
            line(shape as unknown as number[]);
            ctx.moveTo(foot, 0);
            ctx.arc(0, 0, foot, 0, 2 * Math.PI, true);
            ctx.fillStyle = surface;
            ctx.globalAlpha = 0.6;
            ctx.fill('evenodd');
            ctx.fillStyle = fill(module);
            ctx.globalAlpha = silent ? 0.25 : 0.6;
            ctx.fill('evenodd');
            ctx.beginPath();
            line(shape as unknown as number[]);
            ctx.strokeStyle = peak(module);
            ctx.globalAlpha = silent ? 0.35 : 1;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
        ctx.restore();
    }

    /** What a ring adds up. */
    const COUNTS: Partial<Record<ModuleId, IndicatorId>> = {
        positions: 'km',
        listening: 'listened',
        watching: 'watched',
        messages: 'messages',
        photos: 'photos',
        steps: 'steps',
        health: 'slept',
    };
    /** A ring's name: what it holds of health is the sleep. */
    const nameOf = (module: ModuleId) => (module === 'health' ? 'Sleep' : moduleById(module).label);

    function tip(x: number, y: number): string | null {
        const { cx, cy, inner, outer, step } = layout(size.width, size.height);
        const r = Math.hypot(x - cx, y - cy);
        if (r < inner || r > outer) return null;
        const ring = rings[Math.min(rings.length - 1, Math.floor((r - inner) / step))];
        const turn = (Math.atan2(y - cy, x - cx) / (2 * Math.PI) + 1.25) % 1;
        const hour = Math.floor(turn * 24) % 24;
        const value = ring.tally.totals[hour];
        const id = COUNTS[ring.module];
        const text = id
            ? `${indicatorText(id, value, measure)}${id === 'photos' || id === 'messages' ? ` ${plural(value, id.slice(0, -1))}` : id === 'steps' ? ' steps' : ''}`
            : `${value.toLocaleString()} ${plural(value, 'entry', 'entries')}`;
        return `${nameOf(ring.module)}, ${hourLabel(hour)} to ${hourLabel((hour + 1) % 24)}\n${text}`;
    }
</script>

<BoardCanvas
    {frame}
    {paint}
    {tip}
    label="Hours of the day, a ring each for {rings.map(({ module }) => nameOf(module)).join(', ')}"
/>
