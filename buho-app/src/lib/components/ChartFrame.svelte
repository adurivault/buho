<script lang="ts">
    import ShareMenu from '#lib/components/ShareMenu.svelte';
    import type { ShareSource } from '#lib/export/index.ts';

    interface Props {
        /**
         * Builds the chart at the width given: one of the D3 factories. Drawn
         * again when anything it reads changes.
         */
        chart: (width: number) => HTMLElement | SVGElement;
        /**
         * The narrowest the chart is drawn; on a smaller screen it scrolls.
         * Left out for a chart that has a size of its own.
         */
        minWidth?: number;
        /**
         * Turns on the share control. The name is the file-name stem and the
         * analytics id, so it must be a literal — never a value out of the data.
         */
        share?: { name: string; title?: string; caption?: string };
    }

    let { chart, minWidth, share }: Props = $props();

    let container = $state<HTMLElement | undefined>(undefined);
    let available = $state(0);
    const width = $derived(minWidth === undefined ? 0 : Math.max(minWidth, available));

    const shareSource = $derived<ShareSource | null>(
        share ? { ...share, element: () => container } : null
    );
</script>

<div class="chart-frame" bind:clientWidth={available}>
    <div
        bind:this={container}
        class="chart-scroll"
        {@attach (node) => node.replaceChildren(chart(width))}
    ></div>

    {#if shareSource}
        <!-- No control row to join: the chart is the picture and nothing
             else, so here the corner really is free. -->
        <ShareMenu source={shareSource} vizId={share!.name} floating />
    {/if}
</div>

<style>
    /*
       A positioning context for the share control, and nothing else: the
       scrolling below has to stay on the element that holds the SVG, or a
       chart wider than the phone would scroll its own share button off screen.
    */
    .chart-frame {
        position: relative;
    }

    .chart-scroll {
        /* No width: 100% — let the chart render at the width its factory
           asked for, and scroll it here when it doesn't fit. Several charts have a
           floor well past a phone's width (the calendar asks for 700px), and
           without a scroller of their own that overflow pushed the whole page
           sideways instead. */
        display: block;
        overflow-x: auto;
        /* A swipe that runs off the end of the chart must not hand the gesture
           to the browser's back-navigation. */
        overscroll-behavior-x: contain;
    }
</style>
