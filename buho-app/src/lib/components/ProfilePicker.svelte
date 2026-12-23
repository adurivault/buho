<script lang="ts">
    import NamePicker from './NamePicker.svelte';
    import { getProfiles, type ProfileCount } from '#lib/data/queries/profiles.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import type { WatchingSource } from '#lib/types/watching.ts';
    import { formatDuration } from '#lib/utils/duration.ts';

    /**
     * Which profiles of a shared account count. The export brings all of them, and
     * nothing in it says which one is the reader's, so every one counts at first.
     */
    interface Props {
        source: WatchingSource;
        profiles: ProfileCount[];
    }
    let { source, profiles }: Props = $props();

    const counted = $derived(profiles.filter((profile) => profile.counted));
    const names = $derived(counted.map(({ name }) => name));

    const choices = async () =>
        (await getProfiles())
            .filter((profile) => profile.source === source)
            .map(({ name, minutes }) => ({ name, detail: `${formatDuration(minutes)} watched` }));
</script>

<NamePicker
    question="Which profiles count?"
    confirm="Count these"
    picked={names}
    {choices}
    onSave={(chosen) => dataStore.setProfiles(source, chosen)}
>
    {#snippet current()}
        {#if counted.length === profiles.length}
            Every profile counts: <strong>{names.join(', ')}</strong>
        {:else}
            Only <strong>{names.join(', ')}</strong>
            {counted.length === 1 ? 'counts' : 'count'}
        {/if}
    {/snippet}
</NamePicker>
