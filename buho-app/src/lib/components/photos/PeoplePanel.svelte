<script lang="ts" module>
    import type { FaceSpot } from '#lib/data/queries/photosQueries.ts';

    export interface PersonRow {
        /** Photos' id for the person. */
        key: string;
        /** Null for someone nobody named. */
        name: string | null;
        /** Photos in the selection this person is in. */
        photos: number;
        face: FaceSpot | null;
    }
</script>

<script lang="ts">
    import FaceAvatar from './FaceAvatar.svelte';
    import InfoHint from '#lib/components/InfoHint.svelte';

    /**
     * Who is in the photos selected, most often first.
     *
     * Picking someone keeps only the photos they are in, so the others in the
     * list are then ranked by how often they appear *with* them; a second pick
     * narrows to the photos of both. The people picked stay at the top.
     * Someone nobody named is listed too, by their face, once Photos has met
     * them a few times.
     */
    interface Props {
        rows: PersonRow[];
        selected: string[];
        /** Photos in the selection, for the share each person is in. */
        total: number;
        onToggle: (key: string) => void;
        onClear: () => void;
    }

    let { rows, selected, total, onToggle, onClear }: Props = $props();

    const SHOWN = 80;
    let filter = $state('');

    const ordered = $derived.by(() => {
        const picked = selected.map(
            (key) =>
                rows.find((row) => row.key === key) ?? { key, name: null, photos: 0, face: null }
        );
        const needle = filter.trim().toLowerCase();
        const others = rows.filter(
            (row) =>
                !selected.includes(row.key) &&
                row.photos > 0 &&
                (!needle || (row.name ?? '').toLowerCase().includes(needle))
        );
        return { picked, others: others.slice(0, SHOWN), more: Math.max(0, others.length - SHOWN) };
    });

    const top = $derived(Math.max(1, ...ordered.others.map((row) => row.photos)));

    const percent = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

    const UNNAMED = 'Not named';
    const label = (row: PersonRow) => row.name ?? UNNAMED;

    /** "Alex and Sam", "Alex and someone not named", "2 people not named". */
    const together = $derived.by(() => {
        const names = ordered.picked.flatMap((row) => (row.name ? [row.name] : []));
        const unnamed = ordered.picked.length - names.length;
        if (unnamed === 1) names.push('someone not named');
        else if (unnamed > 1) names.push(`${unnamed.toLocaleString()} people not named`);
        return names.join(' and ');
    });
</script>

<div class="people">
    <header>
        <h3>
            People
            <InfoHint
                text="The people you named in Photos, and those Photos grouped and nobody named once it has seen them a few times. Pick someone to keep only their photos: the list then ranks who appears with them."
            />
        </h3>
        {#if selected.length}
            <button type="button" class="clear" onclick={onClear}>Clear</button>
        {/if}
    </header>

    {#if selected.length}
        <p class="with">
            {total.toLocaleString()} photo{total === 1 ? '' : 's'} with {together}
        </p>
        <ul class="picked">
            {#each ordered.picked as row (row.key)}
                <li>
                    <button type="button" class="row selected" onclick={() => onToggle(row.key)}>
                        <FaceAvatar name={row.name} face={row.face} size={30} />
                        <span class="name" class:unnamed={!row.name}>{label(row)}</span>
                        <span class="remove" aria-label="Remove {label(row)}">×</span>
                    </button>
                </li>
            {/each}
        </ul>
        {#if ordered.others.length}
            <p class="caption">Also in these photos</p>
        {/if}
    {/if}

    {#if rows.length > 12}
        <input
            class="filter"
            type="search"
            placeholder="Find someone"
            bind:value={filter}
            aria-label="Find someone"
        />
    {/if}

    {#if rows.length === 0}
        <p class="empty">Photos has grouped nobody’s faces in this library yet.</p>
    {:else}
        <ul class="list">
            {#each ordered.others as row (row.key)}
                <li>
                    <button
                        type="button"
                        class="row"
                        onclick={() => onToggle(row.key)}
                        title="{row.photos.toLocaleString()} photos · {percent(row.photos)}%"
                    >
                        <FaceAvatar name={row.name} face={row.face} size={30} />
                        <span class="name" class:unnamed={!row.name}>{label(row)}</span>
                        <span class="bar" aria-hidden="true">
                            <span style:width="{(row.photos / top) * 100}%"></span>
                        </span>
                        <span class="count">{row.photos.toLocaleString()}</span>
                    </button>
                </li>
            {/each}
        </ul>
        {#if ordered.more > 0}
            <p class="caption">and {ordered.more.toLocaleString()} more</p>
        {/if}
    {/if}
</div>

<style>
    .people {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        min-height: 0;
        height: 100%;
    }

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }

    h3 {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.875rem;
        font-weight: 600;
    }

    .clear {
        font-size: 0.75rem;
        color: var(--module-accent);
    }

    .with,
    .caption,
    .empty {
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
    }

    .filter {
        width: 100%;
        padding: 0.3rem 0.5rem;
        font-size: 0.8125rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md, 6px);
        background: hsl(var(--background));
    }

    .list,
    .picked {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .list {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
    }

    .row {
        width: 100%;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) 30% auto;
        align-items: center;
        gap: 0.5rem;
        padding: 0.2rem 0.35rem;
        border-radius: var(--radius-md, 6px);
        text-align: left;
        font-size: 0.8125rem;
    }

    .row:hover {
        background: hsl(var(--muted) / 0.6);
    }

    .row.selected {
        grid-template-columns: auto minmax(0, 1fr) auto;
        background: var(--module-soft);
    }

    .name.unnamed {
        font-style: italic;
        color: hsl(var(--muted-foreground));
    }

    .name {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .bar {
        height: 6px;
        border-radius: 3px;
        background: hsl(var(--muted));
        overflow: hidden;
    }

    .bar span {
        display: block;
        height: 100%;
        background: var(--module-fill);
    }

    .count {
        font-variant-numeric: tabular-nums;
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
    }

    .remove {
        color: var(--module-accent);
        font-size: 1rem;
        line-height: 1;
    }
</style>
