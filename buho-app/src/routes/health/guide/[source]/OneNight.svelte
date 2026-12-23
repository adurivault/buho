<script lang="ts">
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import NightChart from '#lib/components/guide/NightChart.svelte';
    import { getNightEnding, type NightDetail } from '#lib/data/queries/healthGuideQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { formatDay } from '#lib/utils/dates.ts';

    /**
     * The night that ended on the day looked at, an invented one until there is an
     * export with nights.
     */
    interface Props {
        source: string;
        example: NightDetail;
        /** What the drawing leaves to say. */
        caption?: string;
    }

    let { source, example, caption = '' }: Props = $props();

    const { guide } = getGuideContext();
    const nights = guide.ofDay((date) => getNightEnding(source, date));
    const own = $derived(guide.ready ? nights.value[0] : undefined);
</script>

<GuideFigure
    caption={`${
        own && guide.day
            ? `The night that ended on ${formatDay(guide.day)}. It follows the day picked further down.`
            : guide.ready
              ? 'An invented night: none ended on the day picked further down.'
              : 'An invented night.'
    } ${caption}`.trim()}
    example
>
    <NightChart night={own ?? example} label="One night, stage by stage" />
</GuideFigure>
