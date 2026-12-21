<script lang="ts">
    import type { Snippet } from 'svelte';
    import { resolve } from '$app/paths';
    import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';

    /**
     * The top of a guide: what it is about, in a title a search result can
     * show, a lede that says what the reader will come away knowing, and the
     * way to the page that says how to get the export it describes.
     */
    interface Props {
        kicker: string;
        /** Between the kicker and the title: the guides of the other services, when there are some. */
        picker?: Snippet;
        title: string;
        /** The export the guide is about, by its catalog id. */
        source: string;
        lede: Snippet;
        /** Under the lede: the facts about the export, then the reader's own summary or the way in. */
        children?: Snippet;
    }

    let { kicker, picker, title, source, lede, children }: Props = $props();

    /** A library on the Mac's disk is found, not requested. */
    const local = $derived(CATALOG_SOURCES.find((entry) => entry.id === source)?.local);
</script>

<header class="hero">
    <p class="kicker">{kicker}</p>
    {#if picker}{@render picker()}{/if}
    <h1>{title}</h1>
    <div class="lede guide-prose">{@render lede()}</div>
    <a class="get" href={resolve('/sources/[source]', { source })}>
        {local ? `Where to find your ${local.name}` : 'How to get this export'} →
    </a>
    {#if children}
        <div class="after">{@render children()}</div>
    {/if}
</header>

<style>
    .hero {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }

    .kicker {
        margin: 0;
        font-size: var(--text-label);
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--module-accent);
    }

    h1 {
        margin: 0;
        max-width: 22ch;
        font-size: var(--text-title);
        line-height: 1.15;
        text-wrap: balance;
    }

    .lede :global(p:first-child) {
        font-size: var(--text-subheading);
        line-height: 1.6;
        color: hsl(var(--foreground));
    }

    .get {
        align-self: flex-start;
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
        text-decoration: underline;
        text-decoration-thickness: 1px;
        text-underline-offset: 3px;
    }

    .get:hover {
        color: hsl(var(--foreground));
    }

    .after {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        margin-top: 0.75rem;
    }
</style>
