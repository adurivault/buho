<script lang="ts">
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import type { WeekHourCell } from '#lib/data/queries/common.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { weekHourChart } from '#lib/visualizations/d3/weekHour.ts';

    /** Every day of the window added together: one cell per hour of each weekday. */
    interface Props {
        cells: WeekHourCell[];
        /** What is counted, for the chart's name: "Steps by weekday and hour". */
        label: string;
        /** What a cell counts, over the colour steps. */
        legend: string;
        format?: (value: number) => string;
    }

    let { cells, label, legend, format = (value) => value.toLocaleString() }: Props = $props();

    const { guide } = getGuideContext();
</script>

<ChartFrame
    chart={(width) => weekHourChart(cells, { width, module: guide.module, label, legend, format })}
    minWidth={520}
    share={{ name: `${guide.module}-week`, title: label }}
/>
