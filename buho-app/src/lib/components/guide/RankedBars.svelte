<script lang="ts" module>
    export interface RankedRow {
        id: string;
        label: string;
        /** Under the label, in the export's own spelling: a code, a field value. */
        detail?: string | null;
        /** The figure at the end of the row, already formatted. */
        figure: string;
        /** The bar's length, 0 to 1. */
        share: number;
    }
</script>

<script lang="ts">
    /**
     * A short ranked list in words: each row a label, the export's own term
     * under it, a figure and a bar. For the breakdowns a guide wants read rather
     * than looked at — six reasons, eight places — where a chart would only add
     * an axis to decode.
     */
    interface Props {
        rows: RankedRow[];
        /** The list's accessible name. */
        label: string;
        /** Labels as written, not capitalised: searches, titles, names. */
        verbatim?: boolean;
        /** Said in place of the list when there are no rows. */
        empty?: string;
    }

    let { rows, label, verbatim = false, empty }: Props = $props();
</script>

{#if rows.length === 0 && empty}
    <p class="empty">{empty}</p>
{/if}
<ol class="ranked" class:verbatim aria-label={label}>
    {#each rows as row (row.id)}
        <li>
            <div class="text">
                <span class="label">{row.label}</span>
                {#if row.detail}<span class="detail">{row.detail}</span>{/if}
            </div>
            <span class="figure">{row.figure}</span>
            <div class="track" aria-hidden="true">
                <span class="bar" style:width="{Math.max(row.share * 100, 0.5)}%"></span>
            </div>
        </li>
    {/each}
</ol>

<style>
    .ranked {
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 0.65rem;
    }

    li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-areas:
            'text figure'
            'track track';
        gap: 0.25rem 0.75rem;
        align-items: baseline;
    }

    .text {
        grid-area: text;
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0.15rem 0.5rem;
        min-width: 0;
    }

    .label {
        font-size: var(--text-body);
        color: hsl(var(--foreground));
    }

    .ranked:not(.verbatim) .label::first-letter {
        text-transform: uppercase;
    }

    .empty {
        margin: 0;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .detail {
        font-family: var(--font-mono);
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
        overflow-wrap: anywhere;
    }

    .figure {
        grid-area: figure;
        text-align: right;
        font-size: var(--text-body);
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--foreground));
        white-space: nowrap;
    }

    .track {
        grid-area: track;
        height: 6px;
        border-radius: 3px;
        background: var(--chart-grid);
        overflow: hidden;
    }

    .bar {
        display: block;
        height: 100%;
        border-radius: 3px;
        background: var(--module-peak);
    }
</style>
