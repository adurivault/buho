<script lang="ts">
    import { labelledReadings, type RhythmRow } from '#lib/visualizations/healthGuide.ts';
    import { clock } from '#lib/utils/dates.ts';

    /**
     * A short window of readings, one row per signal and one dot per reading,
     * its value written above it, so the rhythm each signal is written at
     * shows side by side. Where the dots are too close for every value, every
     * other one is written; each dot's title still holds its own.
     */
    interface Props {
        rows: Array<RhythmRow & { every?: string | null; unit?: string }>;
        /** Minutes after midnight the window opens at. */
        start: number;
        /** How long it lasts, in minutes. */
        length: number;
        label: string;
    }

    let { rows, start, length, label }: Props = $props();

    const RIGHT = 14;
    const ROW = 34;
    const AXIS = 18;
    /** The room a written value needs from the next, in pixels, by its length. */
    const roomFor = (texts: string[]) =>
        Math.max(0, ...texts.map((text) => text.length)) * 6.5 + 10;
    /** The least room between two clock labels under the rows. */
    const MARK_ROOM = 44;

    let width = $state(0);

    const labelWidth = $derived(width < 480 ? 104 : 132);
    const plot = $derived(Math.max(0, width - labelWidth - RIGHT));
    const height = $derived(rows.length * ROW + AXIS);
    const xOf = (minute: number) => labelWidth + ((minute - start) / length) * plot;
    /** A clock label every five minutes, or every ten where five would touch. */
    const markEvery = $derived((plot / length) * 5 >= MARK_ROOM ? 5 : 10);
    const marks = $derived(
        Array.from(
            { length: Math.floor(length / markEvery) + 1 },
            (_, index) => start + index * markEvery
        )
    );

    const format = (value: number) => (Math.round(value * 10) / 10).toLocaleString();
    const titleOf = (row: Props['rows'][number], reading: { minute: number; value: number }) =>
        `${row.label}, ${clock(reading.minute)}: ${format(reading.value)} ${row.unit ?? ''}`.trim();
</script>

<div class="rhythm" bind:clientWidth={width}>
    {#if width > 0}
        <svg {width} {height} role="img" aria-label={label}>
            {#each rows as row, index (row.id)}
                {@const top = index * ROW}
                {@const y = top + 22}
                {@const xs = row.readings.map((reading) => xOf(reading.minute))}
                {@const texts = row.readings.map((reading) => format(reading.value))}
                {@const shown = labelledReadings(xs, roomFor(texts))}
                <text class="name" x="0" y={top + 17}>{row.label}</text>
                {#if row.every}
                    <text class="every" x="0" y={top + 30}>{row.every}</text>
                {/if}
                <line class="track" x1={labelWidth} x2={labelWidth + plot} y1={y} y2={y} />
                {#each row.readings as reading, dot (dot)}
                    <circle class="dot" cx={xs[dot]} cy={y} r="3.5">
                        <title>{titleOf(row, reading)}</title>
                    </circle>
                    {#if shown.has(dot)}
                        <text class="value" x={xs[dot]} y={y - 8}>{texts[dot]}</text>
                    {/if}
                {/each}
            {/each}
            {#each marks as minute (minute)}
                <text class="hour" x={xOf(minute)} y={height - 4}>{clock(minute)}</text>
            {/each}
        </svg>
    {/if}
</div>

<style>
    .rhythm {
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

    .every {
        font-size: var(--text-label);
        fill: var(--chart-muted);
    }

    .track {
        stroke: var(--chart-grid);
        stroke-width: 1;
    }

    .dot {
        fill: var(--module-peak);
    }

    .value {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        text-anchor: middle;
        fill: var(--chart-ink);
    }

    .hour {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        text-anchor: middle;
        fill: var(--chart-muted);
    }
</style>
