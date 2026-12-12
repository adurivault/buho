<script lang="ts">
    import type { CensusRow } from '#lib/visualizations/photosGuide.ts';
    import { percent } from '#lib/visualizations/photosGuide.ts';
    import { categoricalColor, otherColor } from '#lib/utils/dimensionColors.ts';

    /**
     * What the app guessed about every face, one bar per guess: each bar split
     * by the codes the app gave, in code order, with the codes named under it.
     * Hover a part of a bar to find it in the words under it.
     */
    interface Props {
        rows: CensusRow[];
    }

    let { rows }: Props = $props();

    let hovered = $state<string | null>(null);

    const key = (row: CensusRow, code: number) => `${row.attribute}:${code}`;

    /** A code's colour, by its place in the row: past the eight hues, the neutral, never a repeat. */
    const colorOf = (index: number) => (index < 8 ? categoricalColor(index) : otherColor());
</script>

<ul class="census" aria-label="The app's guesses about every face">
    {#each rows as row (row.attribute)}
        <li>
            <div class="head">
                <span class="label">{row.label}</span>
                <span class="total">{row.faces.toLocaleString()} faces</span>
            </div>
            <div class="bar" aria-hidden="true">
                {#each row.segments as segment, index (segment.code)}
                    <span
                        role="presentation"
                        class:dim={hovered !== null && hovered !== key(row, segment.code)}
                        style:flex-grow={segment.faces}
                        style:background={colorOf(index)}
                        onpointerenter={() => (hovered = key(row, segment.code))}
                        onpointerleave={() => (hovered = null)}
                    ></span>
                {/each}
            </div>
            <p class="codes">
                {#each row.segments as segment, index (segment.code)}
                    <span class="code" class:on={hovered === key(row, segment.code)}>
                        <i style:background={colorOf(index)}></i>{segment.word}
                        <b>{percent(segment.share)}</b>
                    </span>
                {/each}
            </p>
        </li>
    {/each}
</ul>

<style>
    .census {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
        gap: 1rem 2rem;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        min-width: 0;
    }

    .head {
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        font-size: var(--text-small);
    }

    .label {
        font-weight: 600;
        color: hsl(var(--foreground));
    }

    .total {
        font-variant-numeric: tabular-nums;
        color: hsl(var(--muted-foreground));
    }

    .bar {
        display: flex;
        gap: 2px;
        height: 12px;
    }

    .bar span {
        min-width: 2px;
        flex-basis: 0;
        border-radius: 3px;
        transition: opacity 0.12s;
    }

    .bar span.dim {
        opacity: 0.3;
    }

    .codes {
        display: flex;
        flex-wrap: wrap;
        gap: 0.1rem 0.75rem;
        margin: 0;
        font-size: var(--text-label);
        line-height: 1.5;
        color: hsl(var(--muted-foreground));
    }

    .code {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
    }

    .code.on {
        color: hsl(var(--foreground));
    }

    .code i {
        width: 8px;
        height: 8px;
        border-radius: 2px;
    }

    .code b {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--foreground));
    }
</style>
