<script lang="ts" module>
    export interface GuideContentsEntry {
        /** The step's anchor, as on its `GuideStep`. */
        id: string;
        number: number;
        title: string;
        /** The part of the guide the step opens, named over it in the list. */
        part?: string;
    }
</script>

<script lang="ts">
    import type { Snippet } from 'svelte';
    import { onMount } from 'svelte';

    /**
     * A guide laid out as an article: one reading column for the prose, figures
     * as wide as the column allows, and on a wide screen the list of steps
     * beside it, marking the one being read.
     *
     * The prose styles are `:global` under `.guide-article` because the steps
     * are slotted in from the page and carry the page's style scope, not this
     * component's.
     */
    interface Props {
        /** The steps, for the contents list. Leave empty for none. */
        contents?: GuideContentsEntry[];
        children: Snippet;
    }

    let { contents = [], children }: Props = $props();

    let current = $state<string | null>(null);

    // The step being read is the last one whose top has passed the upper third
    // of the window, so a long step stays current while it is read.
    onMount(() => {
        if (contents.length === 0 || typeof IntersectionObserver === 'undefined') return;
        const visible = new Set<string>();
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) visible.add(entry.target.id);
                    else visible.delete(entry.target.id);
                }
                const firstVisible = contents.find((entry) => visible.has(entry.id));
                if (firstVisible) current = firstVisible.id;
            },
            { rootMargin: '-25% 0px -55% 0px' }
        );
        for (const entry of contents) {
            const node = document.getElementById(entry.id);
            if (node) observer.observe(node);
        }
        return () => observer.disconnect();
    });
</script>

<div class="guide-article" class:has-contents={contents.length > 0}>
    <div class="main">
        {@render children()}
    </div>

    {#if contents.length > 0}
        <nav class="contents" aria-label="Steps of this guide">
            <p class="contents-title">In this guide</p>
            <ol>
                {#each contents as entry (entry.id)}
                    {#if entry.part}
                        <li class="part" aria-hidden="true">{entry.part}</li>
                    {/if}
                    <li>
                        <a
                            href="#{entry.id}"
                            class:current={current === entry.id}
                            aria-current={current === entry.id ? 'location' : undefined}
                        >
                            <span class="n">{String(entry.number).padStart(2, '0')}</span>
                            <span>{entry.title}</span>
                        </a>
                    </li>
                {/each}
            </ol>
        </nav>
    {/if}
</div>

<style>
    .guide-article {
        /* The measure for running text; figures take the whole column. */
        --guide-prose: 40rem;
        max-width: 74rem;
        margin: 0 auto;
        padding: 3.5rem 2rem 7rem;
    }

    .main {
        display: flex;
        flex-direction: column;
        gap: 6rem;
        min-width: 0;
    }

    .contents {
        display: none;
    }

    @media (min-width: 1240px) {
        .guide-article.has-contents {
            display: grid;
            grid-template-columns: minmax(0, 1fr) 13rem;
            gap: 4.5rem;
        }

        .contents {
            display: block;
            position: sticky;
            top: 2.5rem;
            align-self: start;
        }
    }

    @media (max-width: 640px) {
        .guide-article {
            padding: 2rem 1rem 5rem;
        }

        .main {
            gap: 4.5rem;
        }
    }

    .contents-title {
        margin: 0 0 0.75rem;
        font-size: var(--text-label);
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
    }

    .contents ol {
        margin: 0;
        padding: 0;
        list-style: none;
        border-left: 1px solid hsl(var(--border));
    }

    .contents .part {
        margin: 0.9rem 0 0.2rem -1px;
        padding-left: 0.85rem;
        border-left: 2px solid transparent;
        font-size: var(--text-label);
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground) / 0.8);
    }

    .contents .part:first-child {
        margin-top: 0;
    }

    .contents a {
        display: grid;
        grid-template-columns: 1.6rem minmax(0, 1fr);
        gap: 0.35rem;
        margin-left: -1px;
        padding: 0.35rem 0 0.35rem 0.85rem;
        border-left: 2px solid transparent;
        font-size: var(--text-small);
        line-height: 1.35;
        color: hsl(var(--muted-foreground));
        text-decoration: none;
        transition:
            color 0.15s,
            border-color 0.15s;
    }

    .contents a:hover {
        color: hsl(var(--foreground));
    }

    .contents a.current {
        color: hsl(var(--foreground));
        border-left-color: var(--module-accent);
    }

    .contents .n {
        font-variant-numeric: tabular-nums;
        color: var(--module-accent);
    }

    /* --- the prose, wherever the page puts it ------------------------------ */

    .guide-article :global(.guide-prose) {
        max-width: var(--guide-prose);
    }

    .guide-article :global(.guide-prose p) {
        margin: 0;
        font-size: var(--text-lede);
        line-height: 1.7;
        color: hsl(var(--foreground) / 0.88);
        text-wrap: pretty;
    }

    .guide-article :global(.guide-prose p + p) {
        margin-top: 1rem;
    }

    .guide-article :global(.guide-prose strong),
    .guide-article :global(.guide-note strong) {
        font-weight: 600;
        color: hsl(var(--foreground));
    }

    /* A field name, as the export spells it, wherever the guide writes one in a sentence. */
    .guide-article :global(:is(.guide-prose, .guide-note, .guide-tile, figcaption, h3) code) {
        font-family: var(--font-mono);
        font-size: 0.85em;
        padding: 0.1em 0.35em;
        border-radius: 4px;
        background: var(--module-soft);
        color: hsl(var(--foreground));
        white-space: nowrap;
    }

    /* Headline figures: a row of tiles, a figure over what it counts. */
    .guide-article :global(.guide-tiles) {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
        gap: 0.75rem;
    }

    .guide-article :global(.guide-tile) {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        padding: 1rem 1.1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    .guide-article :global(.guide-tile code) {
        align-self: flex-start;
        margin-top: 0.2rem;
        font-size: var(--text-label);
    }

    .guide-article :global(.guide-tile-value) {
        font-size: var(--text-figure);
        font-weight: 700;
        line-height: 1.15;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--foreground));
    }

    .guide-article :global(.guide-tile-label) {
        font-size: var(--text-small);
        line-height: 1.4;
        color: hsl(var(--muted-foreground));
    }

    /*
     * A value read from the reader's own file, wherever the guide prints one:
     * in the face the listings print values in, and the module's colour, so
     * it stands apart from the text that holds for any file.
     */
    .guide-article :global(.guide-value) {
        font-family: var(--font-mono);
        font-size: 0.9em;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: var(--module-accent);
        white-space: nowrap;
    }

    /* The way on, at the end of a guide. */
    .guide-article :global(.guide-cta) {
        align-self: flex-start;
        padding: 0.6rem 1.1rem;
        border-radius: var(--radius-pill);
        background: var(--module-accent);
        font-size: var(--text-body);
        font-weight: 600;
        color: hsl(var(--background));
        text-decoration: none;
    }

    .guide-article :global(.guide-cta:hover) {
        filter: brightness(1.05);
    }

    .guide-article :global(.guide-links) {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 1rem;
    }

    .guide-article :global(.guide-link) {
        font-size: var(--text-body);
        font-weight: 600;
        color: hsl(var(--foreground));
        text-decoration: underline;
        text-decoration-color: var(--module-accent);
        text-underline-offset: 3px;
    }

    .guide-article :global(.guide-prose a) {
        color: inherit;
        text-decoration: underline;
        text-decoration-color: var(--module-accent);
        text-underline-offset: 3px;
    }
</style>
