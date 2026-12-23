<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import type { ChatsSummary } from '#lib/data/queries/messagesGuideQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { extraParts } from '#lib/visualizations/messagesGuide.ts';

    /** The end of a sentence about attachments: how many of each there are, when there are any. */
    let { summary }: { summary: ChatsSummary | undefined } = $props();

    const { guide } = $derived(getGuideContext());
    const extras = $derived(extraParts(summary ?? null));

    const joint = (index: number) =>
        index === 0 ? '' : index === extras.length - 1 ? ' and ' : ', ';
</script>

{#if guide.blank || (guide.ready && extras.length > 0)}: here, {#each extras as part, index (part.key)}{joint(
            index
        )}<GuideValue value={part.value} />
        {part.noun}{/each}{/if}
