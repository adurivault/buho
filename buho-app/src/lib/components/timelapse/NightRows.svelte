<script lang="ts">
    /**
     * The nights of the days counted, a row each: from the hour it began to the
     * hour it ended, the latest on top and the others moving down under it. The
     * two lines are when a night began and ended on average.
     */
    import { nightHour, nightRange, nightShare, type Night } from '#lib/calendar/nights.ts';
    import { SINCE_START } from '#lib/calendar/tally.ts';
    import { clock, DAY_MS, dayMs, formatDay } from '#lib/utils/dates.ts';
    import { formatHoursMinutes } from '#lib/utils/duration.ts';
    import { ease, type Frame } from '#lib/visualizations/timelapseBoard.ts';
    import BoardCanvas, { LABEL_PX, type Pen } from './BoardCanvas.svelte';

    interface Props {
        /** Every night, in the order they ended. */
        nights: Night[];
        firstMs: number;
        window: number;
        frame: Frame;
    }

    let { nights, firstMs, window: counted, frame }: Props = $props();

    const EASE_MS = 300;
    /** The tallest a row gets, when a handful of nights share the tile. */
    const ROW_MAX = 15;
    /** Room for the averages above the rows, and for the hours below. */
    const TOP = 18;
    const BOTTOM = 18;
    /** Shorter than this is a nap: drawn, and left out of the averages. */
    const NAP_MINUTES = 180;

    const range = $derived(nightRange(nights));
    /** The day each night ended on, counted from the history's first. */
    const days = $derived(nights.map((night) => (dayMs(night.date) - firstMs) / DAY_MS));
    /** Whole hours of the axis that get a name, three apart. */
    const hours = $derived.by(() => {
        const out: number[] = [];
        for (let at = Math.ceil(range.from / 180) * 180; at <= range.to; at += 180) out.push(at);
        return out;
    });

    /** Where the averages stand as drawn; null until there is a night. */
    let means: [number, number] | null = null;
    let shown = { width: 0, top: 0, row: 0, from: 0, to: -1, index: 0 };

    /** The first night that ended on `day` or after. */
    function firstFrom(day: number): number {
        let lo = 0;
        let hi = days.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (days[mid] < day) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    const wall = (minute: number) => clock(Math.round(((minute % 1440) + 1440) % 1440) % 1440);

    function paint({ ctx, width, height, font, ink, muted, grid, fill, peak }: Pen, now: Frame) {
        const index = Math.floor(now.index);
        const oldest = counted === SINCE_START ? (days[0] ?? 0) : index - counted + 1;
        const from = firstFrom(oldest);
        const to = firstFrom(index + 1) - 1;
        const rows = Math.max(1, index - oldest + 1);
        const room = height - TOP - BOTTOM;
        const row = Math.min(ROW_MAX, room / rows);
        const xOf = (minute: number) => nightShare(minute, range) * width;
        shown = { width, top: TOP, row, from, to, index };

        ctx.strokeStyle = grid;
        ctx.lineWidth = 1;
        ctx.fillStyle = muted;
        ctx.font = font(LABEL_PX);
        for (const at of hours) {
            const x = xOf(at);
            ctx.beginPath();
            ctx.moveTo(x, TOP);
            ctx.lineTo(x, height - BOTTOM);
            ctx.stroke();
            ctx.textAlign = x < 8 ? 'left' : x > width - 8 ? 'right' : 'center';
            ctx.fillText(String(nightHour(at)), x, height - 6);
        }

        // Between two days the rows slide, so a slow film moves instead of jumping.
        const slide = counted === SINCE_START ? 0 : (now.index - index) * row;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, TOP, width, room);
        ctx.clip();
        let begins = 0;
        let ends = 0;
        let whole = 0;
        const gap = row > 4 ? 1 : 0;
        for (let i = from; i <= to; i++) {
            const { start, end, slept } = nights[i];
            const age = index - days[i];
            const x = xOf(start);
            ctx.fillStyle = age === 0 ? peak('health') : fill('health');
            ctx.globalAlpha = (slept > 0 ? 1 : 0.4) * (1 - 0.55 * (age / rows));
            ctx.fillRect(
                x,
                TOP + age * row + slide,
                Math.max(1, xOf(end) - x),
                Math.max(0.75, row - gap)
            );
            if (end - start < NAP_MINUTES) continue;
            begins += start;
            ends += end;
            whole++;
        }
        ctx.restore();
        ctx.globalAlpha = 1;

        if (whole === 0) {
            means = null;
            return;
        }
        const target: [number, number] = [begins / whole, ends / whole];
        means = means
            ? [
                  ease(means[0], target[0], now.dt, EASE_MS),
                  ease(means[1], target[1], now.dt, EASE_MS),
              ]
            : target;
        ctx.font = font(LABEL_PX, 600);
        means.forEach((minute, k) => {
            const x = xOf(minute);
            ctx.strokeStyle = ink;
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(x, TOP - 2);
            ctx.lineTo(x, height - BOTTOM);
            ctx.stroke();
            ctx.fillStyle = ink;
            // Towards the middle, where there is always room.
            ctx.textAlign = k === 0 ? 'left' : 'right';
            ctx.fillText(wall(minute), x, 7);
        });
    }

    function tip(_x: number, y: number): string | null {
        const { top, row, from, to, index } = shown;
        const day = index - Math.floor((y - top) / row);
        const held = [];
        for (let i = from; i <= to; i++) if (days[i] === day) held.push(nights[i]);
        if (y < top || held.length === 0) return null;
        const lines = held.map(
            ({ start, end, slept }) =>
                `${wall(start)}–${wall(end)}${slept > 0 ? ` · ${formatHoursMinutes(slept * 60)} asleep` : ''}`
        );
        return [formatDay(held[0].date), ...lines].join('\n');
    }
</script>

<BoardCanvas
    {frame}
    {paint}
    {tip}
    label="The nights, a row each from the hour it began to the hour it ended"
/>
