<script lang="ts">
    import type { Snippet } from 'svelte';
    import { sectionView } from '#lib/actions/sectionView.ts';

    /**
     * One part of a guide: its number, a heading, and the paragraphs and
     * figures under it. A part is several paragraphs that follow one idea
     * through, never a heading over a sentence. The id is the anchor the
     * contents list links to and the analytics id, so it must be a literal.
     */
    interface Props {
        id: string;
        number: number;
        title: string;
        /** The part of the guide this step opens, if it opens one. */
        part?: string;
        children: Snippet;
    }

    let { id, number, title, part, children }: Props = $props();
</script>

<section class="step" {id} use:sectionView={id} aria-labelledby="{id}-title">
    {#if part}
        <p class="part">{part}</p>
    {/if}
    <header class="head">
        <p class="n">{String(number).padStart(2, '0')}</p>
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

    .n {
        margin: 0 0 0.6rem;
        font-size: var(--text-label);
        font-weight: 700;
        letter-spacing: 0.04em;
        font-variant-numeric: tabular-nums;
        color: var(--module-accent);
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
