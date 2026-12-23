<script lang="ts">
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import type { ReactionCount } from '#lib/data/queries/messagesGuideQueries.ts';
    import { reactionRows } from '#lib/visualizations/messagesGuide.ts';

    let { reactions }: { reactions: ReactionCount[] } = $props();
</script>

<GuideFigure
    caption="The reactions used most, and the share of them on your messages."
    ready={reactions.length > 0}
    empty="No reaction in this export."
    placeholderHeight={240}
>
    <RankedBars rows={reactionRows(reactions)} label="Reactions by use" verbatim />
</GuideFigure>
