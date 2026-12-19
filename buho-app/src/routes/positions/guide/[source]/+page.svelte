<script lang="ts">
    import TimelineGuide from './TimelineGuide.svelte';
    import TracksGuide from './TracksGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();
</script>

<!-- A new guide from the top on every source, nothing carried over from the last.
     Timeline's export is a log of a life, written by Google; the others are
     recorded tracks, and share one guide. -->
{#key data.source}
    {#if data.source === 'google-timeline'}
        <TimelineGuide />
    {:else}
        <TracksGuide source={data.source} />
    {/if}
{/key}
