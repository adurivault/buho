<script lang="ts">
    import type { NightDetail } from '#lib/data/queries/healthGuideQueries.ts';
    import { SLEEP_STAGES } from '#lib/types/sleep.ts';
    import { clock } from '#lib/utils/dates.ts';
    import { nightLanes, stageLabel } from '#lib/visualizations/healthGuide.ts';
    import { sleepStops } from '#lib/visualizations/sleepColors.ts';

    /**
     * One night, from its beginning to its end: a row per stage, awake at the top,
     * and the sleeper going up and down between them. Under it, on the same clock,
     * the heart rate variability where the export has it.
     */
    interface Props {
        night: NightDetail;
        label: string;
    }

    let { night, label }: Props = $props();

    const LANE = 24;
    const BAND = 76;
    const GAP = 18;
    const AXIS = 22;
    const LEFT = 64;
    /** Half of "01:00", which can stand at the very end. */
    const RIGHT = 18;
    /** Values further apart than this are not joined: nothing was read between. */
    const BREAK_MINUTES = 20;

    let width = $state(0);

    const plot = $derived(Math.max(0, width - LEFT - RIGHT));
    const xOf = (minute: number) =>
        LEFT + ((minute - night.start) / Math.max(1, night.end - night.start)) * plot;
    const lanes = $derived(nightLanes(night));
    const yOf = $derived((stage: (typeof lanes)[number]) => lanes.indexOf(stage) * LANE);
    const colors = $derived(
        new Map(sleepStops().map(({ value, color }) => [SLEEP_STAGES[value].id, color]))
    );

    const readings = $derived(night.variability);
    const lanesHeight = $derived(lanes.length * LANE);
    const bandTop = $derived(lanesHeight + GAP);
    const bottom = $derived(readings.length > 1 ? bandTop + BAND : lanesHeight);
    const height = $derived(bottom + AXIS);

    const low = $derived(Math.min(...readings.map(({ value }) => value)));
    const high = $derived(Math.max(...readings.map(({ value }) => value)));
    const line = $derived.by(() => {
        let path = '';
        let previous = -Infinity;
        for (const { minute, value } of readings) {
            const y = bandTop + BAND - 6 - ((value - low) / (high - low || 1)) * (BAND - 28);
            path += `${minute - previous <= BREAK_MINUTES ? 'L' : 'M'}${xOf(minute).toFixed(1)},${y.toFixed(1)}`;
            previous = minute;
        }
        return path;
    });

    /** Whole hours, as many as there is room to name. */
    const hours = $derived.by(() => {
        const every = plot / ((night.end - night.start) / 60) < 44 ? 120 : 60;
        const out: number[] = [];
        for (let at = Math.ceil(night.start / every) * every; at <= night.end; at += every)
            out.push(at);
        return out;
    });

    const wall = (minute: number) => clock((Math.round(minute) + 2880) % 1440);
</script>

<div class="night" bind:clientWidth={width}>
    {#if width > 0}
        <svg {width} {height} role="img" aria-label={label}>
            {#each hours as hour (hour)}
                <line class="hour" x1={xOf(hour)} x2={xOf(hour)} y1="0" y2={bottom} />
                <text class="hour-label" x={xOf(hour)} y={height - 5}>{wall(hour)}</text>
            {/each}
            {#each lanes as stage (stage)}
                <text class="stage" x={LEFT - 10} y={yOf(stage) + LANE / 2 + 4}>
                    {stageLabel(stage)}
                </text>
            {/each}
            {#each night.stretches as stretch, index (index)}
                {@const next = night.stretches[index + 1]}
                {#if next && next.start - stretch.end < 1 && next.stage !== stretch.stage}
                    <line
                        class="step"
                        x1={xOf(next.start)}
                        x2={xOf(next.start)}
                        y1={yOf(stretch.stage) + LANE / 2}
                        y2={yOf(next.stage) + LANE / 2}
                    />
                {/if}
            {/each}
            {#each night.stretches as stretch, index (index)}
                <rect
                    x={xOf(stretch.start)}
                    y={yOf(stretch.stage) + 4}
                    width={Math.max(1.5, xOf(stretch.end) - xOf(stretch.start))}
                    height={LANE - 8}
                    rx="2"
                    fill={colors.get(stretch.stage)}
                >
                    <title>
                        {stageLabel(stretch.stage)}, {wall(stretch.start)}–{wall(stretch.end)}
                    </title>
                </rect>
            {/each}
            {#if readings.length > 1}
                <rect class="track" x={LEFT} y={bandTop} width={plot} height={BAND} rx="4" />
                <text class="band-title" x={LEFT + 6} y={bandTop + 14}>
                    Heart rate variability, ms
                </text>
                <text class="bound" x={LEFT - 6} y={bandTop + 26}>{Math.round(high)}</text>
                <text class="bound" x={LEFT - 6} y={bandTop + BAND - 3}>{Math.round(low)}</text>
                <path class="curve" d={line} />
            {/if}
        </svg>
    {/if}
</div>

<style>
    .night {
        width: 100%;
    }

    svg {
        display: block;
    }

    .hour {
        stroke: var(--chart-grid);
        stroke-width: 1;
    }

    .hour-label,
    .stage,
    .bound {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        fill: var(--chart-muted);
    }

    .hour-label {
        text-anchor: middle;
    }

    .stage,
    .bound {
        text-anchor: end;
    }

    .stage {
        fill: var(--chart-ink);
    }

    .step {
        stroke: var(--chart-muted);
        stroke-width: 1;
        stroke-opacity: 0.6;
    }

    .track {
        fill: var(--chart-grid);
        fill-opacity: 0.25;
    }

    .band-title {
        font-size: var(--text-label);
        font-weight: 600;
        fill: var(--chart-ink);
    }

    .curve {
        fill: none;
        stroke: var(--module-peak);
        stroke-width: 1.5;
        stroke-linejoin: round;
    }
</style>
