<script lang="ts">
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import type { DayAmount } from '#lib/data/queries/common.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';

    /** One row per year, one column per day; a click opens the day. */
    interface Props {
        /** The days of the window, unless the figure counts something else. */
        days?: DayAmount[];
        /** The legend's title, with its unit: "Steps / day". */
        legend: string;
        format?: (value: number) => string;
        share: { name: string; title: string };
    }

    const { guide } = getGuideContext();

    let {
        days = guide.days,
        legend,
        format = (value) => value.toLocaleString(),
        share,
    }: Props = $props();
</script>

<ChartFrame
    chart={(width) =>
        yearStripsChart(days, {
            width,
            module: guide.module,
            legend,
            format,
            onPick: guide.openDay,
            selected: guide.day,
        })}
    minWidth={560}
    {share}
/>
