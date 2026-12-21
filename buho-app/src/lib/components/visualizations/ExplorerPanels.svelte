<script lang="ts">
    import type { Snippet } from 'svelte';
    import ChevronLeft from '@lucide/svelte/icons/chevron-left';
    import ChevronRight from '@lucide/svelte/icons/chevron-right';
    import { trackControl } from '#lib/analytics.ts';
    import type { ModuleId } from '#lib/data/modules.ts';
    import {
        explorerPanels,
        togglePanel,
        type PanelSide,
    } from '#lib/stores/explorerPanels.svelte.ts';

    /**
     * An Explorer's two halves, and the handle between them that folds either
     * one so the other takes the whole width.
     *
     * A folded half is hidden, not unmounted, and keeps the exact size it had:
     * its zoom, its scroll and the map's viewport — which is a filter — are
     * untouched when it comes back.
     *
     * On a narrow window the halves stack and the page scrolls, so there is no
     * width to give away: the handle goes, and a folded half shows again.
     */
    interface Props {
        module: ModuleId;
        /** What the pair is, for assistive tech. */
        label: string;
        /** What the right half shows, as the handle names it: "treemap". */
        rightName: string;
        /** The right half's width, any CSS length; the left takes the rest. */
        rightWidth: string;
        left: Snippet;
        right: Snippet;
    }

    let { module, label, rightName, rightWidth, left, right }: Props = $props();

    const folded = $derived(explorerPanels.folded(module));

    /** With one half folded, only the button that brings it back is left. */
    const buttons = $derived(
        (['left', 'right'] as const)
            .filter((side) => folded === null || folded === side)
            .map((side) => ({
                side,
                label: `${folded === side ? 'Show' : 'Hide'} the ${side === 'left' ? 'timeline' : rightName}`,
                // The arrow points where the handle is about to go.
                Arrow: (side === 'left') === (folded === null) ? ChevronLeft : ChevronRight,
            }))
    );

    function toggle(side: PanelSide) {
        trackControl(`${module}-explorer`, 'panels', folded === side ? 'both' : `${side}-folded`);
        togglePanel(module, side);
    }
</script>

<section
    class="explorer-grid"
    aria-label={label}
    data-folded={folded}
    style:--right-width={rightWidth}
>
    <div class="half left">{@render left()}</div>

    <div class="gutter">
        <div class="handle">
            {#each buttons as { side, label, Arrow } (side)}
                <button type="button" aria-label={label} title={label} onclick={() => toggle(side)}>
                    <Arrow size={14} strokeWidth={2.25} aria-hidden="true" />
                </button>
            {/each}
        </div>
    </div>

    <div class="half right">{@render right()}</div>
</section>

<style>
    .explorer-grid {
        --gutter: 1rem;
        position: relative;
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr) var(--gutter) var(--right-width);
        grid-template-rows: minmax(0, 1fr);
    }

    .half {
        min-width: 0;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
    }

    .gutter {
        display: flex;
        align-items: center;
        justify-content: center;
    }

    /* Wider than the gutter: it overlaps the padding of the panels it parts,
       never their charts. */
    .handle {
        flex: none;
        z-index: 3;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        background: hsl(var(--card));
    }

    .handle button {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 1.5rem;
        height: 1.9rem;
        border: none;
        background: transparent;
        color: hsl(var(--muted-foreground));
        cursor: pointer;
        transition:
            color 0.18s ease,
            background-color 0.18s ease;
    }

    .handle button:hover {
        color: var(--module-accent);
        background: var(--module-soft);
    }

    .handle button:focus-visible {
        outline: 2px solid var(--module-accent);
        outline-offset: -2px;
        border-radius: var(--radius-pill);
    }

    @media (min-width: 1024px) {
        [data-folded='left'] {
            grid-template-columns: var(--gutter) minmax(0, 1fr);
        }

        [data-folded='right'] {
            grid-template-columns: minmax(0, 1fr) var(--gutter);
        }

        /* Out of the grid, at the size it has in it. */
        [data-folded='left'] > .left,
        [data-folded='right'] > .right {
            position: absolute;
            inset-block: 0;
            visibility: hidden;
        }

        [data-folded='left'] > .left {
            left: 0;
            width: calc(100% - var(--gutter) - var(--right-width));
        }

        [data-folded='right'] > .right {
            right: 0;
            width: var(--right-width);
        }
    }

    /* Below a certain width, stack the halves and let the page scroll:
       impossible to keep everything legible in a single screen. */
    @media (max-width: 1023px) {
        .explorer-grid {
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: auto auto;
            gap: 1rem;
        }

        .half {
            grid-template-rows: auto;
        }

        .gutter {
            display: none;
        }
    }
</style>
