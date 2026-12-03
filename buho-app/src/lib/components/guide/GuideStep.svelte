<script lang="ts">
    import type { Snippet } from 'svelte';
    import { sectionView } from '#lib/actions/sectionView.ts';

    /**
     * One step of a guide: its number, what it is about in a few words, a
     * heading, and whatever it has to show. The id is the anchor the contents
     * list links to and the analytics id, so it must be a literal.
     */
    interface Props {
        id: string;
        number: number;
        /** A few words over the heading: often the fields the step is about. */
        kicker?: string;
        title: string;
        /** The part of the guide this step opens, if it opens one. */
        part?: string;
        children: Snippet;
    }

    let { id, number, kicker, title, part, children }: Props = $props();
</script>

<section class="step" {id} use:sectionView={id} aria-labelledby="{id}-title">
    {#if part}
        <p class="part">{part}</p>
    {/if}
    <header class="head">
        <p class="kicker">
            <span class="n">{String(number).padStart(2, '0')}</span>
            {#if kicker}<span class="label">{kicker}</span>{/if}
        </p>
        <h2 id="{id}-title">{title}</h2>
    </header>
    <div class="body">
        {@render children()}
    </div>
</section>

<style>
    .step {
        scroll-margin-top: 2rem;
    }

    .part {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin: 0 0 1.75rem;
        font-size: var(--text-label);
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
    }

    .part::after {
        content: '';
        flex: 1;
        height: 1px;
        background: hsl(var(--border));
    }

    .head {
        max-width: var(--guide-prose, 40rem);
        margin-bottom: 1.5rem;
    }

    .kicker {
        display: flex;
        align-items: baseline;
        gap: 0.6rem;
        margin: 0 0 0.6rem;
        font-size: var(--text-label);
        letter-spacing: 0.04em;
        color: hsl(var(--muted-foreground));
    }

    .n {
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        color: var(--module-accent);
    }

    .label {
        font-family: var(--font-mono);
    }

    h2 {
        margin: 0;
        font-size: var(--text-heading);
        line-height: 1.25;
        text-wrap: balance;
    }

    .body {
        display: flex;
        flex-direction: column;
        gap: 1.75rem;
    }
</style>
