<script lang="ts">
    import type { Snippet } from 'svelte';
    import { sectionView } from '#lib/actions/sectionView.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { pad } from '#lib/utils/dates.ts';

    /**
     * One part of a guide: its number, a heading, and the paragraphs and
     * figures under it. A part is several paragraphs that follow one idea
     * through, never a heading over a sentence.
     */
    interface Props {
        /** One of the steps the guide lists, which holds its title. */
        id: string;
        children: Snippet;
    }

    let { id, children }: Props = $props();

    const { steps } = getGuideContext();
    const index = $derived(steps.findIndex((step) => step.id === id));
</script>

<section class="step" {id} use:sectionView={id} aria-labelledby="{id}-title">
    <header class="head">
        <p class="n">{pad(index + 1)}</p>
        <h2 id="{id}-title">{steps[index].title}</h2>
    </header>
    <div class="body">
        {@render children()}
    </div>
</section>

<style>
    .step {
        scroll-margin-top: 2rem;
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
