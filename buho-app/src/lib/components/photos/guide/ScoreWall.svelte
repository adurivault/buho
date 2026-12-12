<script lang="ts">
    import { flip } from 'svelte/animate';
    import { cubicInOut } from 'svelte/easing';
    import type { ScoredPhoto } from '#lib/data/queries/photosGuideQueries.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { isFlaw, scoreLabel } from '#lib/photos/scores.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';
    import { ordinal, rankBy } from '#lib/visualizations/photosGuide.ts';
    import { sequentialColors } from '#lib/visualizations/themeColors.ts';
    import PhotoThumb from '../PhotoThumb.svelte';
    import PhotoPeek, { peekAt, type PeekAt, type PeekRow } from './PhotoPeek.svelte';

    /**
     * The same photos, sorted by one of the app's scores and then by another:
     * pick a score and they move to their places, the highest first, reading
     * left to right and down. "Date taken" puts them back in time order. The
     * strip under each photo is its year. A click opens the photo where it
     * is, with its value and its place on every score offered.
     */
    interface Props {
        sample: ScoredPhoto[];
        /** The scores to offer, in order; the first is sorted by first. */
        scores: PhotoScoreId[];
    }

    let { sample, scores }: Props = $props();

    let frame = $state<HTMLElement | null>(null);
    let width = $state(0);
    let peek = $state<PeekAt | null>(null);

    type Order = PhotoScoreId | 'date';

    let picked = $state<Order | null>(null);
    let hovered = $state<string | null>(null);

    const order = $derived<Order>(picked ?? scores[0] ?? 'date');
    const ranked = $derived(order === 'date' ? sample : rankBy(sample, order));
    const positions = $derived(new Map(ranked.map((photo, i) => [photo.uuid, i])));

    const years = $derived.by(() => {
        const all = sample.map((photo) => photo.year);
        return all.length ? { first: Math.min(...all), last: Math.max(...all) } : null;
    });
    const ramp = $derived.by(() => {
        void themeStore.theme;
        return sequentialColors('photos', 6);
    });
    const yearColor = (year: number) => {
        if (!years || years.last === years.first) return ramp[ramp.length - 1];
        const at = (year - years.first) / (years.last - years.first);
        return ramp[Math.round(at * (ramp.length - 1))];
    };

    const shown = $derived(hovered ? sample.find((photo) => photo.uuid === hovered) : null);

    /** Every score offered, sorted once, to tell a photo's place on each. */
    const places = $derived(
        new Map(
            scores.map((id) => [
                id,
                new Map(
                    rankBy(sample, id)
                        .filter((photo) => photo.scores[id] !== undefined)
                        .map((photo, i) => [photo.uuid, i + 1])
                ),
            ])
        )
    );

    const peeked = $derived(peek ? sample.find((photo) => photo.uuid === peek!.uuid) : null);
    const peekRows = $derived<PeekRow[]>(
        peeked
            ? scores.map((id) => {
                  const value = peeked.scores[id];
                  const place = places.get(id)?.get(peeked.uuid);
                  return {
                      label: scoreLabel(id),
                      value:
                          value === undefined || place === undefined
                              ? 'not scored'
                              : `${formatScore(value)} · ${ordinal(place)}`,
                      current: id === order,
                  };
              })
            : []
    );

    function sortBy(next: Order) {
        picked = next;
        peek = null;
    }
    const formatDay = (date: string) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    const formatScore = (value: number | undefined) =>
        value === undefined
            ? 'not scored'
            : value.toLocaleString(undefined, {
                  minimumFractionDigits: 3,
                  maximumFractionDigits: 3,
              });
</script>

<div class="wall" bind:this={frame} bind:clientWidth={width}>
    <div class="orders" role="group" aria-label="Rank the photos by">
        {#each scores as id (id)}
            <button
                type="button"
                class:active={order === id}
                aria-pressed={order === id}
                onclick={() => sortBy(id)}
            >
                {scoreLabel(id)}{#if isFlaw(id)}<span class="flaw">flaw</span>{/if}
            </button>
        {/each}
        <button
            type="button"
            class="date"
            class:active={order === 'date'}
            aria-pressed={order === 'date'}
            onclick={() => sortBy('date')}
        >
            Date taken
        </button>
    </div>

    <div class="ends">
        <span aria-hidden="true">
            {order === 'date' ? 'Oldest' : `Highest ${scoreLabel(order).toLowerCase()}`}
        </span>
        <p class="status" aria-live="polite">
            {#if shown}
                <strong>{formatDay(shown.date)}</strong>
                {#if order !== 'date'}
                    · {scoreLabel(order)}
                    {formatScore(shown.scores[order])} ·
                    {((positions.get(shown.uuid) ?? 0) + 1).toLocaleString()} of {ranked.length.toLocaleString()}
                {/if}
            {:else if years}
                <span class="chart-legend-title">Year</span>
                <span class="years">
                    {years.first}
                    {#each ramp as color, step (step)}<i style:background={color}></i>{/each}
                    {years.last}
                </span>
            {/if}
        </p>
        <span aria-hidden="true">{order === 'date' ? 'newest' : 'lowest'} ↘</span>
    </div>

    <ol
        class="grid"
        aria-label="Photos, {order === 'date'
            ? 'oldest first'
            : `highest ${scoreLabel(order)} first`}"
    >
        {#each ranked as photo (photo.uuid)}
            <li animate:flip={{ duration: (d) => 450 + Math.sqrt(d) * 18, easing: cubicInOut }}>
                <button
                    type="button"
                    class:dim={hovered !== null && hovered !== photo.uuid}
                    class:unscored={order !== 'date' && photo.scores[order] === undefined}
                    aria-label="{formatDay(photo.date)}{order === 'date'
                        ? ''
                        : `, ${scoreLabel(order)} ${formatScore(photo.scores[order])}`}"
                    onpointerenter={() => (hovered = photo.uuid)}
                    onpointerleave={() => (hovered = null)}
                    onfocus={() => (hovered = photo.uuid)}
                    onblur={() => (hovered = null)}
                    aria-haspopup="dialog"
                    onclick={(event) => {
                        if (frame) peek = peekAt(photo.uuid, event.currentTarget, frame);
                    }}
                >
                    <PhotoThumb uuid={photo.uuid} label={String(photo.year)} />
                    <span class="year" style:background={yearColor(photo.year)}></span>
                </button>
            </li>
        {/each}
    </ol>

    {#if peek && peeked}
        <PhotoPeek
            at={peek}
            {width}
            title={formatDay(peeked.date)}
            lines={[`Place among these ${sample.length.toLocaleString()} photos, highest first:`]}
            rows={peekRows}
            onClose={() => (peek = null)}
        />
    {/if}
</div>

<style>
    .wall {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
    }

    .orders {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
    }

    .orders button {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        padding: 0.3rem 0.75rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
        transition:
            border-color 0.15s,
            background 0.15s;
    }

    .orders button:hover {
        border-color: var(--module-accent);
    }

    .orders button.active {
        border-color: var(--module-accent);
        background: var(--module-soft);
        color: var(--module-accent);
        font-weight: 600;
    }

    .orders .date {
        margin-left: auto;
    }

    .flaw {
        font-size: var(--text-label);
        font-weight: 400;
        color: hsl(var(--muted-foreground));
    }

    .ends {
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        gap: 1rem;
        font-size: var(--text-label);
        color: var(--chart-muted);
    }

    .ends > span:last-child {
        text-align: right;
    }

    .grid {
        display: grid;
        grid-template-columns: repeat(10, minmax(0, 1fr));
        gap: 4px;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    @media (max-width: 640px) {
        .grid {
            grid-template-columns: repeat(6, minmax(0, 1fr));
        }
    }

    li {
        aspect-ratio: 1;
        min-width: 0;
    }

    .grid button {
        position: relative;
        display: block;
        width: 100%;
        height: 100%;
        padding: 0;
        border: none;
        border-radius: 5px;
        overflow: hidden;
        background: none;
        cursor: pointer;
        transition: opacity 0.15s;
    }

    .grid button.dim {
        opacity: 0.45;
    }

    .grid button.unscored {
        opacity: 0.25;
    }

    .grid button:hover,
    .grid button:focus-visible {
        outline: 2px solid var(--module-peak);
        outline-offset: 1px;
        opacity: 1;
        z-index: 1;
    }

    .year {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 4px;
    }

    .status {
        min-height: 1.5em;
        margin: 0;
        font-size: var(--text-small);
        font-variant-numeric: tabular-nums;
        color: hsl(var(--muted-foreground));
    }

    .status strong {
        color: hsl(var(--foreground));
    }

    .years {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        margin-left: 0.5rem;
    }

    .years i {
        width: 18px;
        height: 8px;
        border-radius: 2px;
    }

    .years i:first-of-type {
        margin-left: 0.35rem;
    }

    .years i:last-of-type {
        margin-right: 0.35rem;
    }
</style>
