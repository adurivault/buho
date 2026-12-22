<script lang="ts">
    import type { Snippet } from 'svelte';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';

    /**
     * The header's data status, and the way into the import dialog: the import
     * under way, the sample on screen, or what is loaded.
     */
    interface Props {
        /** Set when the sample is on screen: what clearing it does, and does. */
        demo: { title: string; clear: () => void } | null;
        /** Set when there is data: what the pill says of it. */
        loaded: { text: string; title?: string } | null;
        onAdd: () => void;
        /** Shown when nothing is loaded. */
        empty: Snippet;
        /** Whether a phone's header has room for what `loaded` says. */
        short?: boolean;
    }

    let { demo, loaded, onAdd, empty, short = false }: Props = $props();
</script>

<div class="pill">
    {#if dataStore.loading}
        <span class="dot loading"></span>
        <span class="muted">{dataStore.loading.message}</span>
    {:else if demo}
        <!-- The badge is the way out of the sample: without it, the only one
             would be to import something over it. -->
        <button class="chip" type="button" onclick={demo.clear} title={demo.title}>
            <span class="dot demo"></span>
            <span class="demo-text">Demo data</span>
            <span class="clear" aria-hidden="true">✕</span>
        </button>
        <button class="btn primary" type="button" onclick={onAdd}>
            Explore <span class="long">my personal data</span>
        </button>
    {:else if loaded}
        <span class="dot ok" title="Viewing your own data"></span>
        <span class="ok-text" class:long={!short} title={loaded.title}>{loaded.text}</span>
        <button class="btn" type="button" onclick={onAdd}>Add more</button>
    {:else}
        {@render empty()}
    {/if}
</div>

<style>
    .pill {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        padding: 0.25rem 0.35rem 0.25rem 0.75rem;
        background: hsl(var(--secondary) / 0.4);
        font-size: var(--text-body);
    }

    /* Nothing to say: an empty module on a computer. */
    .pill:empty {
        display: none;
    }

    .dot {
        width: 0.5rem;
        height: 0.5rem;
        border-radius: 50%;
        flex: none;
    }

    .dot.loading {
        background: hsl(var(--primary));
        animation: pulse 1.2s ease-in-out infinite;
    }

    .dot.demo {
        background: hsl(var(--muted-foreground));
    }

    .dot.ok {
        background: hsl(var(--owl));
    }

    .muted {
        color: hsl(var(--muted-foreground));
    }

    .demo-text {
        font-weight: 500;
        white-space: nowrap;
    }

    .chip {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        margin: -0.1rem 0;
        padding: 0.1rem 0.5rem 0.1rem 0.1rem;
        border: none;
        border-radius: var(--radius-pill);
        font: inherit;
        cursor: pointer;
        color: hsl(var(--muted-foreground));
        background: transparent;
        transition:
            color 0.15s,
            background-color 0.15s;
    }

    .chip:hover {
        color: hsl(var(--foreground));
        background: hsl(var(--accent));
    }

    .clear {
        font-size: var(--text-label);
        opacity: 0.7;
    }

    .ok-text {
        max-width: 26rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 500;
        color: hsl(var(--owl));
    }

    /* `:global`: the buttons of an empty pill come from outside. */
    .pill :global(.btn) {
        flex: none;
        border: none;
        border-radius: var(--radius-pill);
        padding: 0.2rem 0.7rem;
        font: inherit;
        font-size: var(--text-small);
        white-space: nowrap;
        cursor: pointer;
        color: hsl(var(--muted-foreground));
        background: transparent;
        transition:
            color 0.15s,
            background-color 0.15s;
    }

    .pill :global(.btn:hover) {
        color: hsl(var(--foreground));
        background: hsl(var(--accent));
    }

    .pill :global(.btn.primary) {
        color: hsl(var(--primary-foreground));
        background: hsl(var(--primary));
        font-weight: 600;
    }

    .pill :global(.btn.primary:hover) {
        opacity: 0.9;
    }

    /* A phone's header has room for the switcher and a control, not for a
       sentence: what is left is the state dot, the demo warning — the one thing
       nobody should have to widen a window to see — and the buttons. What is
       loaded and the running import's message are said again below the header,
       by ImportStatus. */
    @media (max-width: 767px) {
        .pill {
            gap: 0.35rem;
            padding: 0.25rem 0.3rem 0.25rem 0.5rem;
        }

        .muted,
        .pill :global(.long) {
            display: none;
        }

        .pill :global(.btn) {
            padding: 0.2rem 0.55rem;
        }
    }

    @keyframes pulse {
        0%,
        100% {
            opacity: 1;
        }
        50% {
            opacity: 0.4;
        }
    }
</style>
