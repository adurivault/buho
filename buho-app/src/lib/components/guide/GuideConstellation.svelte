<script lang="ts" generics="Point extends TimePoint & { at: string }">
    import ConstellationChart from '#lib/components/visualizations/ConstellationChart.svelte';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import type { TimePoint } from '#lib/visualizations/constellation.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';

    /** Every record of the window, by day and time of day; a click opens its day. */
    interface Props {
        points: Point[];
        /** What a point weighs in the bars beside; one each by default. */
        barValue?: (point: Point) => number;
        /** What a hovered point says, over the invitation to open its day. */
        tooltip: (point: Point) => { title: string; lines: string[] };
    }

    let { points, barValue, tooltip }: Props = $props();

    const { guide } = getGuideContext();

    let width = $state(0);
    const height = $derived(Math.round(Math.min(640, Math.max(420, width * 0.6))));
    const color = $derived.by(() => {
        void themeStore.theme;
        return peakColor(guide.module);
    });
</script>

<div class="plot" bind:clientWidth={width}>
    {#if width > 0}
        <ConstellationChart
            data={points}
            {width}
            {height}
            matchedColor={color}
            {barValue}
            formatTooltip={(point) => ({ ...tooltip(point), hint: 'Click to open this day' })}
            onPointPick={(point) => guide.openDay(point.at.slice(0, 10))}
        />
    {/if}
</div>

<style>
    .plot {
        width: 100%;
        min-height: 420px;
    }
</style>
