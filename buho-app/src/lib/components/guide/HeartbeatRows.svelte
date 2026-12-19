<script lang="ts">
    import { HEARTBEATS } from '#lib/visualizations/healthGuide.ts';

    /**
     * Two rows of heartbeats on one time scale, the time between beats written
     * under each gap: varied at rest, even and shorter under stress. It shows
     * the principle behind the stress score with invented beats; the export
     * holds no beat-to-beat times.
     */
    const ROWS = [
        {
            id: 'rest',
            label: 'At rest',
            verdict: 'uneven gaps: a low score',
            gaps: HEARTBEATS.rest,
        },
        {
            id: 'stress',
            label: 'Under stress',
            verdict: 'even gaps: a high score',
            gaps: HEARTBEATS.stress,
        },
    ];

    const LABEL = 150;
    const RIGHT = 12;
    const ROW = 54;

    const span = Math.max(...ROWS.map((row) => row.gaps.reduce((sum, gap) => sum + gap, 0)));
    const beatsOf = (gaps: number[]) =>
        gaps.reduce<number[]>((times, gap) => [...times, times[times.length - 1] + gap], [0]);

    let width = $state(0);

    const plot = $derived(Math.max(0, width - LABEL - RIGHT));
    const xOf = (ms: number) => LABEL + 6 + (ms / span) * (plot - 12);
    /** Room enough between two beats to write their gap under them. */
    const roomy = $derived(plot / ROWS[0].gaps.length > 34);

    /** A beat as a small spike on the baseline. */
    const spike = (x: number, y: number) =>
        `M${x - 6},${y} L${x - 2},${y} L${x},${y - 16} L${x + 2},${y + 6} L${x + 4},${y} L${x + 8},${y}`;
</script>

<div class="beats" bind:clientWidth={width}>
    {#if width > 0}
        <svg
            {width}
            height={ROWS.length * ROW}
            role="img"
            aria-label="Heartbeats at rest and under stress"
        >
            {#each ROWS as row, index (row.id)}
                {@const base = index * ROW + 26}
                {@const beats = beatsOf(row.gaps)}
                <text class="name" x="0" y={base - 6}>{row.label}</text>
                <text class="verdict" x="0" y={base + 11}>{row.verdict}</text>
                <line class="track" x1={LABEL} x2={LABEL + plot} y1={base} y2={base} />
                {#each beats as time, beat (beat)}
                    <path class="spike" d={spike(xOf(time), base)} />
                {/each}
                {#if roomy}
                    {#each row.gaps as gap, beat (beat)}
                        <text
                            class="gap"
                            x={(xOf(beats[beat]) + xOf(beats[beat + 1])) / 2}
                            y={base + 19}
                        >
                            {gap}
                        </text>
                    {/each}
                {/if}
            {/each}
        </svg>
    {/if}
</div>

<style>
    .beats {
        width: 100%;
    }

    svg {
        display: block;
        overflow: visible;
    }

    .name {
        font-size: var(--text-small);
        font-weight: 600;
        fill: var(--chart-ink);
    }

    .verdict {
        font-size: var(--text-label);
        fill: var(--chart-muted);
    }

    .track {
        stroke: var(--chart-grid);
    }

    .spike {
        fill: none;
        stroke: var(--module-peak);
        stroke-width: 2;
        stroke-linejoin: round;
        stroke-linecap: round;
    }

    .gap {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        text-anchor: middle;
        fill: var(--chart-muted);
    }
</style>
