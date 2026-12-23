<script lang="ts">
    import AppleTvGuide from './AppleTvGuide.svelte';
    import NetflixGuide from './NetflixGuide.svelte';
    import PrimeVideoGuide from './PrimeVideoGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();

    const GUIDES = {
        netflix: NetflixGuide,
        'prime-video': PrimeVideoGuide,
        'apple-tv': AppleTvGuide,
    };
    const Guide = $derived(GUIDES[data.source]);
</script>

<!-- A new guide from the top on every service, nothing carried over from the last. -->
<Guide />
