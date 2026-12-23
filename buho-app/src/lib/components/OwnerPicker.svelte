<script lang="ts">
    import { getCorrespondents, type Correspondent } from '#lib/data/queries/owner.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import type { Network } from '#lib/types/messages.ts';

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

    /** Past this many names, finding yours takes a search. */
    const SEARCHABLE = 8;

    let people = $state.raw<Correspondent[] | null>(null);
    let picked = $state.raw<string[]>([]);
    let search = $state('');

    const shown = $derived(
        people?.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase())) ?? []
    );

    async function open() {
        picked = owners;
        search = '';
        people = await getCorrespondents(network);
    }

    function toggle(name: string) {
        picked = picked.includes(name)
            ? picked.filter((other) => other !== name)
            : [...picked, name];
    }

    async function save() {
        people = null;
        await dataStore.setOwner(network, picked);
    }
</script>

<div class="owner">
    {#if people === null}
        <p>
            {#if owners.length > 0}
                You are <strong>{owners.join(', ')}</strong>
            {:else}
                None of these messages are yours
            {/if}
            <button type="button" class="link" onclick={open} disabled={dataStore.isLoading}>
                Change
            </button>
        </p>
    {:else}
        <fieldset>
            <legend>Which of these names are you?</legend>
            {#if people.length > SEARCHABLE}
                <input
                    type="search"
                    placeholder="Find a name"
                    aria-label="Find a name"
                    bind:value={search}
                />
            {/if}
            <div class="names">
                {#each shown as { name, threads, messages } (name)}
                    <label>
                        <input
                            type="checkbox"
                            checked={picked.includes(name)}
                            onchange={() => toggle(name)}
                        />
                        <span class="name">{name}</span>
                        <span class="count">
                            {messages.toLocaleString()} message{messages === 1 ? '' : 's'} in
                            {threads.toLocaleString()} chat{threads === 1 ? '' : 's'}
                        </span>
                    </label>
                {/each}
            </div>
            <div class="actions">
                <button type="button" class="save" onclick={save} disabled={picked.length === 0}>
                    That's me
                </button>
                <button type="button" class="link" onclick={() => (people = null)}>Cancel</button>
            </div>
        </fieldset>
    {/if}
</div>

<style>
    .owner {
        flex-basis: 100%;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    strong {
        font-weight: 500;
        color: hsl(var(--foreground));
    }

    fieldset {
        margin: 0.25rem 0 0.35rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        background: hsl(var(--background));
        padding: 0.6rem 0.75rem;
    }

    legend {
        padding: 0 0.25rem;
        color: hsl(var(--foreground));
    }

    input[type='search'] {
        width: 100%;
        margin-bottom: 0.4rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        background: transparent;
        padding: 0.25rem 0.5rem;
        color: hsl(var(--foreground));
    }

    .names {
        max-height: 11rem;
        overflow-y: auto;
    }

    label {
        display: flex;
        align-items: baseline;
        gap: 0.5rem;
        padding: 0.15rem 0;
        cursor: pointer;
    }

    .name {
        min-width: 0;
        overflow-wrap: anywhere;
        color: hsl(var(--foreground));
    }

    .count {
        margin-left: auto;
        flex: none;
        font-variant-numeric: tabular-nums;
    }

    .actions {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-top: 0.5rem;
    }

    .link {
        color: hsl(var(--muted-foreground));
        text-decoration: underline;
        text-underline-offset: 3px;
        cursor: pointer;
    }

    .link:hover:not(:disabled) {
        color: hsl(var(--foreground));
    }

    .save {
        border-radius: var(--radius-pill);
        background: hsl(var(--foreground));
        padding: 0.2rem 0.75rem;
        font-weight: 600;
        color: hsl(var(--background));
        cursor: pointer;
    }

    button:disabled {
        opacity: 0.5;
        cursor: default;
    }
</style>
