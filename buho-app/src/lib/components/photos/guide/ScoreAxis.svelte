<script lang="ts">
    import type { LadderPhoto, ScoreSpread } from '#lib/data/queries/photosGuideQueries.ts';
    import { ordinal, percent } from '#lib/visualizations/photosGuide.ts';
    import PhotoThumb from '../PhotoThumb.svelte';
    import PhotoPeek, { peekAt, type PeekAt } from './PhotoPeek.svelte';

    /**
     * The overall score of every picture, from 0 to 1: how many pictures got
     * each score, and under it a row of pictures taken at even steps of the
     * ranking, from the lowest score to the highest, each tied to its place
     * on the scale. Click one to see it larger.
     */
    interface Props {
        spread: ScoreSpread;
        ladder: LadderPhoto[];
    }

    let { spread, ladder }: Props = $props();

    const BARS = 120;
    const AXIS = 22;
    const TIES = 46;
    const HEIGHT = BARS + AXIS + TIES;

    let width = $state(0);
    let frame = $state<HTMLElement | null>(null);
    let hovered = $state<string | null>(null);
    let peek = $state<PeekAt | null>(null);

    const most = $derived(Math.max(1, ...spread.counts));
    const step = $derived(spread.counts.length > 0 ? width / spread.counts.length : 0);
    const xOf = (score: number) => Math.max(0, Math.min(1, score)) * width;
    const thumbX = (index: number) => ((index + 0.5) * width) / Math.max(1, ladder.length);

    const TICKS = [0, 0.25, 0.5, 0.75, 1];

    const peeked = $derived(peek ? ladder.find((photo) => photo.uuid === peek!.uuid) : null);

    const formatDay = (date: string) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    const formatScore = (value: number) =>
        value.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 });
</script>

<div class="axis" bind:this={frame} bind:clientWidth={width}>
    {#if width > 0}
        <svg
            class="chart-svg"
            {width}
            height={HEIGHT}
            viewBox="0 0 {width} {HEIGHT}"
            role="img"
            aria-label="Pictures by overall score, from 0 to 1"
        >
            {#each spread.counts as count, index (index)}
                {#if count > 0}
                    <rect
                        class="bar"
                        x={index * step + 1}
                        y={BARS - (count / most) * (BARS - 4)}
                        width={Math.max(1, step - 2)}
                        height={(count / most) * (BARS - 4)}
                        rx={step > 8 ? 2 : 0}
                    />
                {/if}
            {/each}
            {#if spread.median !== null}
                <line
                    class="median"
                    x1={xOf(spread.median)}
                    x2={xOf(spread.median)}
                    y1={0}
                    y2={BARS}
                />
                <text class="median-label" x={xOf(spread.median) + 5} y={10}>half below</text>
            {/if}
            <line class="baseline" x1={0} x2={width} y1={BARS + 0.5} y2={BARS + 0.5} />
            {#each TICKS as tick (tick)}
                <text
                    x={xOf(tick)}
                    y={BARS + 15}
                    fill="currentColor"
                    text-anchor={tick === 0 ? 'start' : tick === 1 ? 'end' : 'middle'}
                >
                    {tick.toLocaleString()}
                </text>
            {/each}
            {#each ladder as photo, index (photo.uuid)}
                <path
                    class="tie"
                    class:on={hovered === photo.uuid}
                    d="M {xOf(photo.score)} {BARS} C {xOf(photo.score)} {BARS +
                        AXIS +
                        TIES * 0.5}, {thumbX(index)} {BARS + AXIS}, {thumbX(index)} {HEIGHT}"
                />
            {/each}
        </svg>
        <ol class="ladder" style:grid-template-columns="repeat({ladder.length}, minmax(0, 1fr))">
            {#each ladder as photo (photo.uuid)}
                <li>
                    <button
                        type="button"
                        class:on={hovered === photo.uuid}
                        aria-label="Score {formatScore(photo.score)}, {formatDay(photo.date)}"
                        onpointerenter={() => (hovered = photo.uuid)}
                        onpointerleave={() => (hovered = null)}
                        onclick={(event) => {
                            if (frame) peek = peekAt(photo.uuid, event.currentTarget, frame);
                        }}
                    >
                        <PhotoThumb uuid={photo.uuid} label={formatScore(photo.score)} />
                    </button>
                    <span class="score">{formatScore(photo.score)}</span>
                </li>
            {/each}
        </ol>
        <div class="ends" aria-hidden="true">
            <span>Lowest score</span>
            <span>Highest score</span>
        </div>
        {#if peek && peeked}
            <PhotoPeek
                at={peek}
                {width}
                title={formatDay(peeked.date)}
                lines={[
                    `Overall score: ${formatScore(peeked.score)}`,
                    peeked.below >= 0.5
                        ? `Higher than ${percent(peeked.below)} of your scored pictures`
                        : `Lower than ${percent(1 - peeked.below)} of your scored pictures`,
                    `${ordinal(Math.round((1 - peeked.below) * Math.max(0, spread.scored - 1)) + 1)} of ${spread.scored.toLocaleString()}`,
                ]}
                onClose={() => (peek = null)}
            />
        {/if}
    {/if}
</div>

<style>
    .axis {
        position: relative;
        width: 100%;
    }

    .bar {
        fill: var(--module-fill);
    }

    .median {
        stroke: var(--chart-ink);
        stroke-width: 1;
        stroke-dasharray: 3 3;
    }

    .median-label {
        fill: var(--chart-muted);
    }

    .baseline {
        stroke: var(--chart-axis);
    }

    .tie {
        fill: none;
        stroke: var(--chart-axis);
        stroke-width: 1;
        transition: stroke 0.12s;
    }

    .tie.on {
        stroke: var(--module-peak);
        stroke-width: 2;
    }

    .ladder {
        display: grid;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.2rem;
        min-width: 0;
    }

    button {
        display: block;
        width: 100%;
        aspect-ratio: 1;
        padding: 0;
        border: none;
        border-radius: 6px;
        overflow: hidden;
        background: none;
        cursor: pointer;
        outline: 2px solid transparent;
        outline-offset: 1px;
        transition: outline-color 0.12s;
    }

    button.on,
    button:focus-visible {
        outline-color: var(--module-peak);
    }

    .score {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        color: hsl(var(--muted-foreground));
    }

    .ends {
        display: flex;
        justify-content: space-between;
        margin-top: 0.4rem;
        font-size: var(--text-label);
        color: var(--chart-muted);
    }
</style>
