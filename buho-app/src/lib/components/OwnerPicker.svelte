<script lang="ts">
    import NamePicker from './NamePicker.svelte';
    import { getCorrespondents } from '#lib/data/queries/owner.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import type { Network } from '#lib/types/messages.ts';
    import { plural } from '#lib/utils/format.ts';

    /**
     * Which of the names in a service's conversations are the reader's own.
     *
     * Several exports never say, so Buho works it out and shows what it settled
     * on. More than one name can be picked: a WhatsApp chat carries the name you
     * went by on the day it was exported.
     */
    interface Props {
        network: Network;
        /** The names taken for the reader's own now. */
        owners: string[];
    }
    let { network, owners }: Props = $props();

    const choices = async () =>
        (await getCorrespondents(network)).map(({ name, threads, messages }) => ({
            name,
            detail: `${messages.toLocaleString()} ${plural(messages, 'message')} in ${threads.toLocaleString()} ${plural(threads, 'chat')}`,
        }));
</script>

<NamePicker
    question="Which of these names are you?"
    confirm="That's me"
    picked={owners}
    {choices}
    onSave={(names) => dataStore.setOwner(network, names)}
>
    {#snippet current()}
        {#if owners.length > 0}
            You are <strong>{owners.join(', ')}</strong>
        {:else}
            None of these messages are yours
        {/if}
    {/snippet}
</NamePicker>
