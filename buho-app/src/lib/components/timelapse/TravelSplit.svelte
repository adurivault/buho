<script lang="ts">
    /** The kilometres of the days counted, split by means of travel: one bar, its parts named under it. */
    import { RollingTally, type DayTallies } from '#lib/calendar/tally.ts';
    import { ACTIVITY_OTHER } from '#lib/data/queries/positionsQueries.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { categoricalColor, otherColor } from '#lib/utils/dimensionColors.ts';
    import { formatKm } from '#lib/utils/format.ts';

    interface Props {
        /** Named as `ACTIVITY_KINDS`. */
        travel: DayTallies;
        firstMs: number;
        count: number;
        window: number;
        index: number;
    }

    let { travel, firstMs, count, window: counted, index }: Props = $props();

    const tally = $derived(new RollingTally(travel, firstMs, counted, count));
    const colors = $derived.by(() => {
        void themeStore.theme;
        return travel.labels.map((_, kind) =>
            kind === ACTIVITY_OTHER ? otherColor() : categoricalColor(kind)
        );
    });
    const parts = $derived.by(() => {
        tally.seek(index);
        const total = tally.totals.reduce((sum, km) => sum + km, 0);
        return travel.labels.flatMap((label, kind) => {
            // A means never taken has no line in the key.
            if (tally.peaks[kind] === 0) return [];
            const km = tally.totals[kind];
            return [{ label, km, share: total > 0 ? km / total : 0, color: colors[kind] }];
        });
    });
</script>

<div class="split">
    <div class="bar" aria-hidden="true">
        {#each parts as { label, share, color } (label)}
            {#if share > 0.002}
                <span style:flex-grow={share} style:background={color}></span>
            {/if}
        {/each}
    </div>
    <ul>
        {#each parts as { label, km, color } (label)}
            <li class:none={km === 0}>
                <span class="key" style:background={color}></span>
                <span>{label}</span>
                <span class="km">{formatKm(km)}</span>
            </li>
        {/each}
    </ul>
</div>

<style>
    .split {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-top: 8px;
    }

    .bar {
        display: flex;
        gap: 2px;
        height: 7px;
        border-radius: 3px;
        overflow: hidden;
        background: hsl(var(--secondary));
    }

    .bar span {
        flex: 0 1 0;
        min-width: 1px;
    }

    ul {
        display: flex;
        flex-wrap: wrap;
        gap: 2px 14px;
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: var(--text-label);
        color: hsl(var(--foreground));
    }

    li {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
    }

    .none {
        opacity: 0.45;
    }

    .key {
        width: 8px;
        height: 8px;
        border-radius: 2px;
    }

    /* As wide as the longest distance, so the ones after it hold still. */
    .km {
        min-width: 4.6em;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }
</style>
