<script lang="ts">
    import type { HourWeekdayCell } from '#lib/data/queries/photosQueries.ts';
    import { sequentialRamp } from '#lib/visualizations/d3/chart.ts';

    /**
     * When in the week photos are taken: a row per weekday, a cell per hour of
     * the clock where each photo was taken, stronger for more photos. The steps
     * are the library's own quantiles, so one wedding afternoon does not wash
     * out every ordinary Sunday.
     */
    interface Props {
        cells: HourWeekdayCell[];
    }

    let { cells }: Props = $props();

    const DAYS = Array.from({ length: 7 }, (_, i) =>
        // 2024-01-01 was a Monday.
        new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' })
    );
    const HOURS = Array.from({ length: 24 }, (_, h) => h);
    const RAMP = sequentialRamp('photos', 6);

    const counts = $derived.by(() => {
        const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
        for (const cell of cells) {
            if (cell.weekday >= 0 && cell.weekday < 7 && cell.hour >= 0 && cell.hour < 24) {
                grid[cell.weekday][cell.hour] = cell.count;
            }
        }
        return grid;
    });

    /** The counts each ramp step starts at, from the non-empty cells. */
    const thresholds = $derived.by(() => {
        const values = counts
            .flat()
            .filter((v) => v > 0)
            .sort((a, b) => a - b);
        if (values.length === 0) return [];
        return RAMP.map((_, i) => values[Math.floor((i / RAMP.length) * values.length)]);
    });

    function colorOf(count: number): string {
        if (count === 0) return 'transparent';
        let step = 0;
        for (let i = 0; i < thresholds.length; i++) if (count >= thresholds[i]) step = i;
        return RAMP[step];
    }

    const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;
</script>

<div class="week-hours" role="img" aria-label="Photos by weekday and hour">
    <span></span>
    {#each HOURS as h (h)}
        <span class="hour">{h % 6 === 0 ? h : ''}</span>
    {/each}
    {#each DAYS as day, d (day)}
        <span class="day">{day}</span>
        {#each HOURS as h (h)}
            <span
                class="cell"
                style:background={colorOf(counts[d][h])}
                title="{day} {hourLabel(h)}–{hourLabel((h + 1) % 24)} · {counts[d][
                    h
                ].toLocaleString()} photo{counts[d][h] === 1 ? '' : 's'}"
            ></span>
        {/each}
    {/each}
</div>

<style>
    .week-hours {
        display: grid;
        grid-template-columns: 2.5rem repeat(24, minmax(0, 1fr));
        gap: 2px;
        font-size: var(--text-label);
        color: var(--chart-muted);
    }

    .hour {
        font-variant-numeric: tabular-nums;
    }

    .day {
        align-self: center;
    }

    .cell {
        aspect-ratio: 1;
        border-radius: 2px;
        outline: 1px solid var(--chart-grid);
        outline-offset: -1px;
    }
</style>
