<script lang="ts">
    import AppleHealthGuide from './AppleHealthGuide.svelte';
    import FitbitGuide from './FitbitGuide.svelte';
    import GarminGuide from './GarminGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();

    const GUIDES = {
        garmin: GarminGuide,
        'apple-health': AppleHealthGuide,
        fitbit: FitbitGuide,
    };
    const Guide = $derived(GUIDES[data.source]);
</script>

<!-- A watch's counters, a phone's records and a tracker's minutes have nothing in
     common, and a guide each; what the counts add up to is one part, shared. -->
<Guide />
