<script lang="ts" module>
    /** A name on offer, and what to say of it. */
    export interface NameChoice {
        name: string;
        /** "1,204 messages in 12 chats" */
        detail: string;
    }
</script>

<script lang="ts">
    import type { Snippet } from 'svelte';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';

    /** What Buho goes by now, said in a line, and the names to pick from to change it. */
    interface Props {
        /** The line: "You are Alex". */
        current: Snippet;
        question: string;
        /** What the button that keeps the choice says. */
        confirm: string;
        picked: string[];
        /** Read when the list opens. */
        choices: () => Promise<NameChoice[]>;
        onSave: (names: string[]) => Promise<void>;
    }
    let { current, question, confirm, picked, choices, onSave }: Props = $props();

    /** Past this many names, finding yours takes a search. */
    const SEARCHABLE = 8;

    let offered = $state.raw<NameChoice[] | null>(null);
    let chosen = $state.raw<string[]>([]);
    let search = $state('');

    const shown = $derived(
        offered?.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase())) ??
            []
    );

    async function open() {
        chosen = picked;
        search = '';
        offered = await choices();
    }

    function toggle(name: string) {
        chosen = chosen.includes(name)
            ? chosen.filter((other) => other !== name)
            : [...chosen, name];
    }

    async function save() {
        offered = null;
        await onSave(chosen);
    }
</script>

<div class="picker">
    {#if offered === null}
        <p>
            {@render current()}
            <button type="button" class="link" onclick={open} disabled={dataStore.isLoading}>
                Change
            </button>
        </p>
    {:else}
        <fieldset>
            <legend>{question}</legend>
            {#if offered.length > SEARCHABLE}
                <input
                    type="search"
                    placeholder="Find a name"
                    aria-label="Find a name"
                    bind:value={search}
                />
            {/if}
            <div class="names">
                {#each shown as { name, detail } (name)}
                    <label>
                        <input
                            type="checkbox"
                            checked={chosen.includes(name)}
                            onchange={() => toggle(name)}
                        />
                        <span class="name">{name}</span>
                        <span class="count">{detail}</span>
                    </label>
                {/each}
            </div>
            <div class="actions">
                <button type="button" class="save" onclick={save} disabled={chosen.length === 0}>
                    {confirm}
                </button>
                <button type="button" class="link" onclick={() => (offered = null)}>Cancel</button>
            </div>
        </fieldset>
    {/if}
</div>

<style>
    .picker {
        flex-basis: 100%;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    p :global(strong) {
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
