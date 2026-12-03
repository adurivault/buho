<script lang="ts">
    import RankedBars, { type RankedRow } from '#lib/components/guide/RankedBars.svelte';
    import type { PlayReasons, ReasonCount } from '#lib/data/queries/listeningGuideQueries.ts';
    import { formatPlayReason } from '#lib/utils/spotify.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';

    /**
     * Why plays started, beside why they stopped: two short ranked lists, each
     * reason in words with Spotify's code under it, so the reader learns the
     * vocabulary of the file while reading their own figures.
     */
    interface Props {
        reasons: PlayReasons;
    }

    let { reasons }: Props = $props();

    /** Past this many, the rare codes are folded into one row. */
    const SHOWN = 6;

    function rows(counts: ReasonCount[], side: 'start' | 'end'): RankedRow[] {
        const total = counts.reduce((sum, count) => sum + count.plays, 0);
        if (total === 0) return [];
        const head: RankedRow[] = counts.slice(0, SHOWN).map((count) => ({
            id: count.reason,
            label: formatPlayReason(count.reason, side) ?? count.reason,
            detail: count.reason,
            figure: percent(count.plays / total),
            share: count.plays / total,
        }));
        const rest = counts.slice(SHOWN).reduce((sum, count) => sum + count.plays, 0);
        if (rest > 0) {
            head.push({
                id: 'other',
                label: 'other reasons',
                figure: percent(rest / total),
                share: rest / total,
            });
        }
        return head;
    }

    const columns = $derived([
        { title: 'Why it started', field: 'reason_start', rows: rows(reasons.start, 'start') },
        { title: 'Why it stopped', field: 'reason_end', rows: rows(reasons.end, 'end') },
    ]);
</script>

<div class="reasons">
    {#each columns as column (column.field)}
        <section class="column" aria-label={column.title}>
            <h3>{column.title} <code>{column.field}</code></h3>
            <RankedBars rows={column.rows} label={column.title} />
        </section>
    {/each}
</div>

<style>
    .reasons {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 2rem;
    }

    @media (max-width: 720px) {
        .reasons {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    h3 {
        margin: 0 0 0.75rem;
        font-size: var(--text-body);
        font-weight: 600;
        display: flex;
        align-items: baseline;
        gap: 0.5rem;
    }

    h3 code {
        font-weight: 400;
        font-size: var(--text-label);
    }
</style>
