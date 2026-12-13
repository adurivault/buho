<script lang="ts">
    import type { LadderPhoto, ScoreSpread } from '#lib/data/queries/photosGuideQueries.ts';
    import { ordinal, percent } from '#lib/visualizations/photosGuide.ts';
    import PhotoThumb from '../PhotoThumb.svelte';
    import PhotoPeek, { peekAt, type PeekAt } from './PhotoPeek.svelte';

    /**
     * The overall score of every picture, from 0 to 1: how many pictures got
     * each score, and under it a row of pictures taken at even steps of the
     * ranking, from the lowest score to the highest. Pointing at a picture
     * marks its score on the chart; pointing at a bar says how many pictures
     * it holds. Click a picture to see it larger.
     */
    interface Props {
        spread: ScoreSpread;
        ladder: LadderPhoto[];
    }

    let { spread, ladder }: Props = $props();

    const BARS = 150;
    /** Room over the tallest bar for the labels of the median and of a picture's score. */
    const HEADROOM = 20;
    const AXIS = 22;
    const HEIGHT = BARS + AXIS;

    let width = $state(0);
    let frame = $state<HTMLElement | null>(null);
    let hovered = $state<string | null>(null);
    let pointed = $state<number | null>(null);
    let peek = $state<PeekAt | null>(null);

    const bins = $derived(spread.counts.length);
    const most = $derived(Math.max(1, ...spread.counts));
    const step = $derived(bins > 0 ? width / bins : 0);
    const xOf = (score: number) => Math.max(0, Math.min(1, score)) * width;
    const heightOf = (count: number) => (count / most) * (BARS - HEADROOM);
    /** The bar a score falls in, as the query counts them. */
    const binOf = (score: number) => Math.min(bins - 1, Math.max(0, Math.floor(score * bins)));

    const marked = $derived(
        hovered ? (ladder.find((photo) => photo.uuid === hovered) ?? null) : null
    );
    const lit = $derived(marked ? binOf(marked.score) : pointed);
    /** The median's label gives way to a picture's score marked close to it. */
    const medianLabelled = $derived(
        spread.median !== null && (!marked || Math.abs(xOf(marked.score) - xOf(spread.median)) > 80)
    );

    const TICKS = [0, 0.25, 0.5, 0.75, 1];

    const peeked = $derived(peek ? ladder.find((photo) => photo.uuid === peek!.uuid) : null);
    const rankOf = (photo: LadderPhoto) =>
        Math.round((1 - photo.below) * Math.max(0, spread.scored - 1)) + 1;

    function point(event: PointerEvent) {
        const index = Math.floor(event.offsetX / Math.max(step, 1e-9));
        pointed = index >= 0 && index < bins && spread.counts[index] > 0 ? index : null;
    }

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
            class:focused={lit !== null}
            {width}
            height={HEIGHT}
            viewBox="0 0 {width} {HEIGHT}"
            role="img"
            aria-label="Pictures by overall score, from 0 to 1"
            onpointermove={point}
            onpointerleave={() => (pointed = null)}
        >
            {#each spread.counts as count, index (index)}
                {#if count > 0}
                    <rect
                        class="bar"
                        class:lit={lit === index}
                        x={index * step + 1}
                        y={BARS - heightOf(count)}
                        width={Math.max(1, step - 2)}
                        height={heightOf(count)}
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
                {#if medianLabelled}
                    <text class="median-label" x={xOf(spread.median) + 5} y={11}>half below</text>
                {/if}
            {/if}
            {#if marked}
                {@const x = xOf(marked.score)}
                {@const end = x > width - 60}
                <line class="mark" x1={x} x2={x} y1={2} y2={BARS} />
                <text
                    class="mark-label"
                    x={end ? x - 5 : x + 5}
                    y={11}
                    text-anchor={end ? 'end' : 'start'}
                >
                    {formatScore(marked.score)}
                </text>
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
        </svg>
        {#if pointed !== null && !marked}
            {@const count = spread.counts[pointed]}
            <div
                class="chart-tooltip"
                style:left="{Math.max(0, Math.min(width - 180, (pointed + 0.5) * step - 90))}px"
                style:top="{Math.max(0, BARS - heightOf(count) - 52)}px"
            >
                <strong>{count.toLocaleString()} {count === 1 ? 'picture' : 'pictures'}</strong>
                <span>
                    scored {formatScore(pointed / bins)} to {formatScore((pointed + 1) / bins)}
                </span>
            </div>
        {/if}
        <ol class="ladder" style:grid-template-columns="repeat({ladder.length}, minmax(0, 1fr))">
            {#each ladder as photo (photo.uuid)}
                <li>
                    <button
                        type="button"
                        class:on={hovered === photo.uuid}
                        aria-label="Score {formatScore(photo.score)}, {formatDay(photo.date)}"
                        onpointerenter={() => (hovered = photo.uuid)}
                        onpointerleave={() => (hovered = null)}
                        onfocus={() => (hovered = photo.uuid)}
                        onblur={() => (hovered = null)}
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
                rows={[
                    { label: 'Overall score', value: formatScore(peeked.score) },
                    { label: 'Pictures scored lower', value: percent(peeked.below) },
                    {
                        label: 'Rank',
                        value: `${ordinal(rankOf(peeked))} of ${spread.scored.toLocaleString()}`,
                    },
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
        transition:
            fill 0.12s,
            opacity 0.12s;
    }

    /* One bar lit, by a picture or the pointer: the others step back, in either theme. */
    .focused .bar:not(.lit) {
        opacity: 0.4;
    }

    .bar.lit {
        fill: var(--module-peak);
    }

    .median {
        stroke: var(--chart-ink);
        stroke-width: 1;
        stroke-dasharray: 3 3;
    }

    .median-label {
        fill: var(--chart-muted);
    }

    .mark {
        stroke: var(--module-peak);
        stroke-width: 2;
    }

    .mark-label {
        font-weight: 600;
        fill: var(--module-peak);
    }

    .baseline {
        stroke: var(--chart-axis);
    }

    .chart-tooltip {
        width: 180px;
    }

    .ladder {
        display: grid;
        gap: 6px;
        margin: 0.9rem 0 0;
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
