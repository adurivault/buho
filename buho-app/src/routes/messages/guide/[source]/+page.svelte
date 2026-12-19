<script lang="ts">
    import MessagesGuide from './MessagesGuide.svelte';
    import type { PageProps } from './$types';

    let { data }: PageProps = $props();
</script>

<!-- A new guide from the top on every service, nothing carried over from the last. -->
{#key data.source}
    <MessagesGuide source={data.source} />
{/key}
