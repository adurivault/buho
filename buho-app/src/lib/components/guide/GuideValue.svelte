<script lang="ts">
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
        /** The figure, already worded; null while there is none to show. */
        value: string | null;
    }

    let { value }: Props = $props();
</script>

{#if value === null}
    <span class="guide-value placeholder" title="Filled in from your export">…</span>
{:else}
    <span class="guide-value">{value}</span>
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
