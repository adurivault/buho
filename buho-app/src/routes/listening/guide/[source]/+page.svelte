<script lang="ts">
    import DeezerGuide from './DeezerGuide.svelte';
    import LastfmGuide from './LastfmGuide.svelte';
    import SpotifyGuide from './SpotifyGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();

    const GUIDES = { spotify: SpotifyGuide, deezer: DeezerGuide, lastfm: LastfmGuide };
    const Guide = $derived(GUIDES[data.source]);
</script>

<!-- A new guide from the top on every service, nothing carried over from the last. -->
<Guide />
