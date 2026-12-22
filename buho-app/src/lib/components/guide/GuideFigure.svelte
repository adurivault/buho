<script lang="ts">
    import type { Snippet } from 'svelte';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';

    /**
     * A figure in a guide, with the caption that says how to read it.
     *
     * The caption is always there, data or not: it is part of the explanation,
     * and it is what a reader without an export (or a crawler) reads in place of
     * the chart. Until there is something to draw, the figure holds its place
     * with an empty frame instead, so the page keeps its shape when the export
     * arrives.
     */
    interface Props {
        caption: string;
        /** The anchor something else on the page scrolls to. */
        id?: string;
        /** Whether this figure has what it draws, once the guide has been read. */
        ready?: boolean;
        /** Said when it has not, by an export that holds none of it. */
        empty?: string;
        /** Drawn from an invented example until there is an export. */
        example?: boolean;
        /** The empty frame's height, roughly the chart's. */
        placeholderHeight?: number;
        /** Controls that rescale the chart, kept right above it. */
        controls?: Snippet;
        /** Without the card around it: for a figure that lays itself out. */
        bare?: boolean;
        children: Snippet;
    }

    let {
        caption,
        id,
        ready = true,
        empty,
        example = false,
        placeholderHeight = 240,
        controls,
        bare = false,
        children,
    }: Props = $props();

    const { guide } = getGuideContext();
    const drawn = $derived((guide.ready || example) && ready);
</script>

<figure class="figure" {id}>
    {#if drawn && controls}
        <div class="controls">{@render controls()}</div>
    {/if}
    {#if drawn}
        <div class="canvas" class:bare>{@render children()}</div>
    {:else}
        <div class="placeholder" style:min-height="{placeholderHeight}px">
            <p>{(guide.ready ? empty : undefined) ?? guide.placeholder}</p>
            {#if guide.offersSample}
                <button type="button" onclick={guide.loadSample} disabled={guide.sampling}>
                    {guide.sampling ? 'Building the sample…' : 'Draw it with the sample'}
                </button>
            {/if}
        </div>
    {/if}
    <figcaption>{caption}</figcaption>
</figure>

<style>
    .figure {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        min-width: 0;
        scroll-margin-top: 1.5rem;
    }

    .controls {
        display: flex;
        flex-wrap: wrap;
        gap: 1rem;
        align-items: flex-end;
    }

    .canvas {
        min-width: 0;
        padding: 1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    .canvas.bare {
        padding: 0;
        border: none;
        background: none;
    }

    .placeholder {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.75rem;
        padding: 1.5rem;
        border: 1px dashed hsl(var(--border-strong) / 0.6);
        border-radius: var(--radius-lg);
        background: repeating-linear-gradient(
            -45deg,
            transparent 0 10px,
            hsl(var(--secondary) / 0.45) 10px 11px
        );
        text-align: center;
    }

    .placeholder p {
        margin: 0;
        max-width: 26rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .placeholder button {
        padding: 0.4rem 0.85rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .placeholder button:hover:not(:disabled) {
        border-color: var(--module-accent);
    }

    .placeholder button:disabled {
        cursor: progress;
        opacity: 0.7;
    }

    figcaption {
        max-width: var(--guide-prose, 40rem);
        font-size: var(--text-small);
        line-height: 1.55;
        color: hsl(var(--muted-foreground));
    }
</style>
