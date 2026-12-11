<script lang="ts">
    import type { PhotoDay } from '#lib/data/queries/photosGuideQueries.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, chartFont, sequentialColors } from '#lib/visualizations/themeColors.ts';
    import { dayOfLeapYear } from '#lib/visualizations/photosGuide.ts';

    /**
     * Every day of the library on a ring per year, the oldest year in the
     * middle: a day's segment as dark as the pictures taken that day were many.
     * 1 January sits just right of the top, the year turns clockwise, and the
     * gap at the top holds the years' labels. Hover a day to read it in the
     * middle, click it to open it.
     */
    interface Props {
        days: PhotoDay[];
        selected?: string | null;
        onPick?: (date: string) => void;
    }

    let { days, selected = null, onPick }: Props = $props();

    const STEPS = 6;
    /** The opening at the top, in radians, where the years are labelled. */
    const GAP = 0.2;
    const SWEEP = Math.PI * 2 - GAP;
    const START = -Math.PI / 2 + GAP / 2;

    let width = $state(0);
    let canvas = $state<HTMLCanvasElement | null>(null);
    let hovered = $state<PhotoDay | null>(null);

    const size = $derived(Math.max(280, Math.min(width, 640)));
    const outer = $derived(size / 2 - 26);
    const inner = $derived(size * 0.15);

    const byDate = $derived(new Map(days.map((day) => [day.date, day])));
    const years = $derived.by(() => {
        if (days.length === 0) return [] as number[];
        const first = Number(days[0].date.slice(0, 4));
        const last = Number(days[days.length - 1].date.slice(0, 4));
        return Array.from({ length: last - first + 1 }, (_, i) => first + i);
    });
    const ring = $derived(years.length > 0 ? (outer - inner) / years.length : 0);

    /** Where the steps of the ramp change, from the counts of the days that have pictures. */
    const thresholds = $derived.by(() => {
        const counts = days
            .map((day) => day.items)
            .filter((n) => n > 0)
            .sort((a, b) => a - b);
        if (counts.length === 0) return [] as number[];
        const at = (q: number) =>
            counts[Math.min(counts.length - 1, Math.floor(q * counts.length))];
        const cuts = [0.3, 0.55, 0.75, 0.9, 0.97].map(at);
        // Increasing, so that every step holds something.
        return cuts.filter((cut, i) => i === 0 || cut > cuts[i - 1]);
    });

    const stepOf = (n: number) => {
        let step = 0;
        while (step < thresholds.length && n > thresholds[step]) step++;
        return step;
    };

    const ramp = $derived.by(() => {
        void themeStore.theme;
        return sequentialColors('photos', STEPS);
    });

    const monthNames = Array.from({ length: 12 }, (_, i) =>
        new Date(Date.UTC(2024, i, 1)).toLocaleDateString(undefined, {
            month: 'short',
            timeZone: 'UTC',
        })
    );
    const MONTH_STARTS = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

    const angleOf = (doy: number) => START + (doy / 366) * SWEEP;

    $effect(() => {
        if (!canvas || width === 0) return;
        void themeStore.theme;
        const colors = chartColors();
        const dpr = window.devicePixelRatio || 1;
        canvas.width = size * dpr;
        canvas.height = size * dpr;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size, size);
        const c = size / 2;
        const slice = SWEEP / 366;

        // The tracks: every day of every year, pale, so empty days still read as days.
        years.forEach((_, i) => {
            const r0 = inner + i * ring;
            ctx.beginPath();
            ctx.arc(c, c, r0 + ring / 2, START, START + SWEEP);
            ctx.strokeStyle = colors.grid;
            ctx.globalAlpha = 0.35;
            ctx.lineWidth = Math.max(1, ring - 1);
            ctx.stroke();
        });
        ctx.globalAlpha = 1;

        for (const day of days) {
            const i = Number(day.date.slice(0, 4)) - years[0];
            const r0 = inner + i * ring;
            const a0 = angleOf(dayOfLeapYear(day.date));
            ctx.beginPath();
            ctx.arc(c, c, r0 + ring / 2, a0, a0 + slice * 0.92);
            ctx.strokeStyle = ramp[Math.min(STEPS - 1, stepOf(day.items))];
            ctx.lineWidth = Math.max(1, ring - 1);
            ctx.stroke();
        }

        // Months: a tick and a name outside the last ring.
        ctx.font = chartFont('label');
        ctx.fillStyle = colors.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        MONTH_STARTS.forEach((start, m) => {
            const a = angleOf(start);
            ctx.beginPath();
            ctx.moveTo(c + Math.cos(a) * (inner - 2), c + Math.sin(a) * (inner - 2));
            ctx.lineTo(c + Math.cos(a) * (outer + 4), c + Math.sin(a) * (outer + 4));
            ctx.strokeStyle = colors.surface;
            ctx.lineWidth = 1.5;
            ctx.stroke();
            const mid = angleOf(start + 15);
            ctx.fillText(
                monthNames[m],
                c + Math.cos(mid) * (outer + 14),
                c + Math.sin(mid) * (outer + 14)
            );
        });

        // Years, in the gap: as many as fit.
        const every = Math.max(1, Math.ceil(12 / Math.max(1, ring)));
        ctx.textAlign = 'right';
        years.forEach((year, i) => {
            if ((years.length - 1 - i) % every !== 0) return;
            const r = inner + i * ring + ring / 2;
            ctx.fillStyle = colors.muted;
            ctx.fillText(String(year), c - 4, c - r);
        });

        // The day picked, outlined in ink.
        const picked = selected ? byDate.get(selected) : null;
        const focus = hovered ?? picked;
        for (const day of [picked, focus]) {
            if (!day) continue;
            const i = Number(day.date.slice(0, 4)) - years[0];
            const r0 = inner + i * ring;
            const a0 = angleOf(dayOfLeapYear(day.date));
            ctx.beginPath();
            ctx.arc(c, c, r0 + ring / 2, a0 - slice * 0.6, a0 + slice * 1.5);
            ctx.strokeStyle = colors.ink;
            ctx.lineWidth = Math.max(3, ring + 2);
            ctx.stroke();
        }
    });

    /** The day under the pointer, if there is one with pictures. */
    function dayAt(event: PointerEvent | MouseEvent): PhotoDay | null {
        if (!canvas || years.length === 0) return null;
        const box = canvas.getBoundingClientRect();
        const x = event.clientX - box.left - box.width / 2;
        const y = event.clientY - box.top - box.height / 2;
        const scale = size / box.width;
        const r = Math.hypot(x, y) * scale;
        if (r < inner || r > outer) return null;
        const i = Math.floor((r - inner) / ring);
        let a = Math.atan2(y, x) - START;
        while (a < 0) a += Math.PI * 2;
        if (a > SWEEP) return null;
        const doy = Math.floor((a / SWEEP) * 366);
        const month = MONTH_STARTS.findLastIndex((start) => start <= doy);
        const date = `${years[i]}-${String(month + 1).padStart(2, '0')}-${String(doy - MONTH_STARTS[month] + 1).padStart(2, '0')}`;
        return byDate.get(date) ?? null;
    }

    const formatDay = (date: string) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });

    const total = $derived(days.reduce((sum, day) => sum + day.items, 0));
    const focusDay = $derived(hovered ?? (selected ? (byDate.get(selected) ?? null) : null));
</script>

<div class="rings" bind:clientWidth={width}>
    {#if width > 0}
        <div class="stage" style:width="{size}px" style:height="{size}px">
            <canvas
                bind:this={canvas}
                style:width="{size}px"
                style:height="{size}px"
                class:pickable={hovered !== null}
                aria-label="Pictures per day, one ring per year from {years[0]} to {years[
                    years.length - 1
                ]}"
                onpointermove={(event) => (hovered = dayAt(event))}
                onpointerleave={() => (hovered = null)}
                onclick={(event) => {
                    const day = dayAt(event);
                    if (day) onPick?.(day.date);
                }}
            ></canvas>
            <div class="readout" style:width="{inner * 1.7}px" aria-live="polite">
                {#if focusDay}
                    <strong>{focusDay.items.toLocaleString()}</strong>
                    <span>{formatDay(focusDay.date)}</span>
                {:else}
                    <strong>{total.toLocaleString()}</strong>
                    <span>
                        pictures in {years.length.toLocaleString()}
                        {years.length === 1 ? 'year' : 'years'}
                    </span>
                {/if}
            </div>
        </div>
        <div class="legend" aria-hidden="true">
            <span class="chart-legend-title">Pictures a day</span>
            <span>1</span>
            <div class="chart-ramp-steps">
                {#each ramp as color, step (step)}
                    <span style:background={color}></span>
                {/each}
            </div>
            <!-- The darkest step holds the days above the last threshold. -->
            <span>{((thresholds[thresholds.length - 1] ?? 0) + 1).toLocaleString()}+</span>
        </div>
    {/if}
</div>

<style>
    .rings {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.75rem;
        width: 100%;
    }

    .stage {
        position: relative;
    }

    canvas {
        display: block;
    }

    canvas.pickable {
        cursor: pointer;
    }

    .readout {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.1rem;
        text-align: center;
        pointer-events: none;
    }

    .readout strong {
        font-size: var(--text-figure);
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--foreground));
    }

    .readout span {
        font-size: var(--text-label);
        line-height: 1.3;
        color: hsl(var(--muted-foreground));
    }

    .legend {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        color: var(--chart-muted);
    }
</style>
