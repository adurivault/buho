<script lang="ts">
    import type { Snippet } from 'svelte';

    /**
     * The top of a guide: what it is about, in a title a search result can
     * show, and a lede that says what the reader will come away knowing.
     */
    interface Props {
        kicker: string;
        /** Between the kicker and the title: the guides of the other services, when there are some. */
        picker?: Snippet;
        title: string;
        lede: Snippet;
        /** Under the lede: the facts about the export, then the reader's own summary or the way in. */
        children?: Snippet;
    }

    let { kicker, picker, title, lede, children }: Props = $props();
</script>

<header class="hero">
    <p class="kicker">{kicker}</p>
    {#if picker}{@render picker()}{/if}
    <h1>{title}</h1>
    <div class="lede guide-prose">{@render lede()}</div>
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

    .after {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        margin-top: 0.75rem;
    }
</style>
