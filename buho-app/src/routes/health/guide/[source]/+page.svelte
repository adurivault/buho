<script lang="ts">
    import AppleHealthGuide from './AppleHealthGuide.svelte';
    import FitbitGuide from './FitbitGuide.svelte';
    import GarminGuide from './GarminGuide.svelte';
    import OuraGuide from './OuraGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();

    const GUIDES = {
        garmin: GarminGuide,
        'apple-health': AppleHealthGuide,
        fitbit: FitbitGuide,
        oura: OuraGuide,
    };
    const Guide = $derived(GUIDES[data.source]);
</script>

<!-- A new guide from the top on every source, nothing carried over from the last. -->
<Guide />
