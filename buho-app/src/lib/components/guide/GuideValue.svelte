<script lang="ts">
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';

    /**
     * A figure read from the reader's export, set in a guide's sentence in the
     * value face.
     *
     * Before there is anything to read (no export, no sample, or the export
     * still being read), a placeholder holds the figure's place, so the
     * sentence is there all the same and shows where the reader's own figure
     * will go.
     */
    interface Props {
        /**
         * The figure, already worded, or how to word it once the export has
         * been read; null while there is none to show.
         */
        value: string | null | (() => string);
    }

    let { value }: Props = $props();

    const context = getGuideContext();
    const shown = $derived.by(() => {
        if (typeof value !== 'function') return value;
        return context.guide.blank ? null : value();
    });
</script>

{#if shown === null}
    <span class="guide-value placeholder" title="Filled in from your export">…</span>
{:else}
    <span class="guide-value">{shown}</span>
{/if}

<style>
    .placeholder {
        display: inline-block;
        min-width: 2.2em;
        padding: 0 0.3em;
        border-radius: 4px;
        background: var(--module-soft);
        line-height: 1.25;
        text-align: center;
        color: color-mix(in srgb, var(--module-accent) 70%, transparent);
    }
</style>
