<script lang="ts">
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import type { PlayLengthBin } from '#lib/data/queries/listeningGuideQueries.ts';
    import { playLengthChart } from '#lib/visualizations/d3/listeningGuideCharts.ts';

    let { bins }: { bins: PlayLengthBin[] } = $props();
</script>

<GuideFigure
    caption="Every play by how long it lasted, in five-second bars. The last bar holds everything over ten minutes."
    ready={bins.length > 0}
    empty="No play here records how long it lasted."
    placeholderHeight={300}
>
    <ChartFrame
        chart={(width) => playLengthChart(bins, { width })}
        minWidth={560}
        share={{ name: 'play-lengths', title: 'How long each play lasted' }}
    />
</GuideFigure>
