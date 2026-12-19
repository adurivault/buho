<script lang="ts">
    import ListeningGuide from './ListeningGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();
</script>

<!-- A new guide from the top on every service, nothing carried over from the last. -->
{#key data.source}
    <ListeningGuide source={data.source} />
{/key}
