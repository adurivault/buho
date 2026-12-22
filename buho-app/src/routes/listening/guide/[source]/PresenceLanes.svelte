<script lang="ts">
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import {
        presenceLanesChart,
        type LaneGroup,
    } from '#lib/visualizations/d3/listeningGuideCharts.ts';
    import { monthsBetween } from '#lib/visualizations/listeningGuide.ts';

    /** What each play came from, a lane each, over the months of the window. */
    interface Props {
        groups: LaneGroup[];
        /** What a lane is: "One lane per kind of device." */
        caption: string;
        empty: string;
        share: { name: string; title: string };
    }

    let { groups, caption, empty, share }: Props = $props();

    const { guide } = getGuideContext();
    const months = $derived(
        guide.days.length > 0
            ? monthsBetween(guide.days[0].date.slice(0, 7), guide.days.at(-1)!.date.slice(0, 7))
            : []
    );
</script>

<GuideFigure
    caption="{caption} The darker the mark, the bigger its share of that month."
    ready={groups.some((group) => group.lanes.length > 0)}
    {empty}
    placeholderHeight={260}
>
    <ChartFrame
        chart={(width) => presenceLanesChart(groups, months, { width })}
        minWidth={560}
        {share}
    />
</GuideFigure>
