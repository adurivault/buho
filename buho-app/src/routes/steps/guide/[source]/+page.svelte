<script lang="ts">
    import AppleHealthGuide from './AppleHealthGuide.svelte';
    import GarminGuide from './GarminGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();
</script>

<!-- A watch's counters and a phone's records are two files with nothing in
     common, and a guide each; what the counts add up to is one part, shared. -->
{#if data.source === 'garmin'}
    <GarminGuide />
{:else}
    <AppleHealthGuide />
{/if}
