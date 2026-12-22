<script lang="ts">
    import type { Snippet } from 'svelte';

    /**
     * One bordered box of an Explorer. Its content is told the room it has, and
     * waits until there is some: a chart has to know its size to be drawn.
     */
    interface Props {
        label: string;
        /** Its height once the panels stack on a narrow window, any CSS length. */
        stackedHeight?: string;
        header?: Snippet;
        children: Snippet<[size: { width: number; height: number }]>;
    }

    let { label, stackedHeight = '26rem', header, children }: Props = $props();

    let width = $state(0);
    let height = $state(0);
</script>

<section class="panel" aria-label={label} style:--stacked-height={stackedHeight}>
    {@render header?.()}
    <div class="content" bind:clientWidth={width} bind:clientHeight={height}>
        {#if width > 0 && height > 0}
            {@render children({ width, height })}
        {/if}
    </div>
</section>

<style>
    .panel {
        flex: 1;
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    .content {
        position: relative;
        flex: 1;
        min-height: 0;
    }

    @media (max-width: 1023px) {
        .content {
            min-height: var(--stacked-height);
        }
    }
</style>
