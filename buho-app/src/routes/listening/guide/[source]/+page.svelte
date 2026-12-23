<script lang="ts">
    import AppleMusicGuide from './AppleMusicGuide.svelte';
    import DeezerGuide from './DeezerGuide.svelte';
    import LastfmGuide from './LastfmGuide.svelte';
    import SpotifyGuide from './SpotifyGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();

    const GUIDES = {
        spotify: SpotifyGuide,
        'apple-music': AppleMusicGuide,
        deezer: DeezerGuide,
        lastfm: LastfmGuide,
    };
    const Guide = $derived(GUIDES[data.source]);
</script>

<!-- A new guide from the top on every service, nothing carried over from the last. -->
<Guide />
