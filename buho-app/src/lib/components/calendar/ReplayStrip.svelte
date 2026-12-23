<script lang="ts">
    /**
     * The replay's clock as a strip: how many events each quarter-hour holds,
     * stacked per layer, over every day — and the scrubber. What has
     * already played is drawn solid, what is still to come faded. Over the bars,
     * the share of the days asleep, from none at the foot to all of them on top.
     */
    import { hourLabel } from '#lib/utils/dates.ts';
    import { DAY_MINUTES } from '#lib/visualizations/dayRaceData.ts';
    import {
        QUARTER_MINUTES,
        REPLAY_LAYERS,
        REPLAY_QUARTERS,
        type ReplayLayer,
    } from '#lib/calendar/replay.ts';

    interface Props {
        quarters: Record<ReplayLayer, Uint32Array>;
        /** The share of the days asleep in each quarter-hour; null not to draw it. */
        asleep?: Float32Array | null;
        /** The layers drawn. */
        layers: ReplayLayer[];
        /** Clock minutes since 04:00. */
        minute: number;
        /** The clock as the reader reads it, for assistive technology. */
        label: string;
        onScrub: (minute: number) => void;
    }

    let { quarters, asleep = null, layers, minute, label, onScrub }: Props = $props();

    const HEIGHT = 40;
    const HOURS = [0, 4, 8, 12, 16, 20, 24];
    const wallHour = (h: number) => hourLabel((4 + h) % 24);

    const drawn = $derived(REPLAY_LAYERS.filter((layer) => layers.includes(layer)));

    /** The days asleep, as a line stepping from one quarter to the next. */
    const asleepPath = $derived.by(() => {
        if (!asleep) return null;
        const y = (share: number) => (HEIGHT - 1 - share * (HEIGHT - 2)).toFixed(2);
        return Array.from(asleep, (share, q) => `${q ? 'L' : 'M'}${q},${y(share)}H${q + 1}`).join(
            ''
        );
    });

    /** Each quarter's bars, bottom up, in units of the busiest quarter. */
    const bars = $derived.by(() => {
        let max = 0;
        for (let q = 0; q < REPLAY_QUARTERS; q++) {
            let total = 0;
            for (const layer of drawn) total += quarters[layer][q];
            max = Math.max(max, total);
        }
        return Array.from({ length: REPLAY_QUARTERS }, (_, q) => {
            let y = HEIGHT;
            return drawn.map((layer) => {
                const h = max ? (quarters[layer][q] / max) * (HEIGHT - 2) : 0;
                y -= h;
                return { layer, y, h };
            });
        });
    });
</script>

<div class="strip">
    <svg viewBox="0 0 {REPLAY_QUARTERS} {HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
        {#each bars as stack, q (q)}
            <g class:ahead={q * QUARTER_MINUTES > minute}>
                {#each stack as bar (bar.layer)}
                    {#if bar.h > 0}
                        <rect
                            x={q + 0.1}
                            y={bar.y}
                            width="0.8"
                            height={bar.h}
                            data-module={bar.layer}
                        />
                    {/if}
                {/each}
            </g>
        {/each}
        {#if asleepPath}
            <path data-module="health" class="asleep" d={asleepPath} />
        {/if}
        <line
            class="playhead"
            x1={(minute / DAY_MINUTES) * REPLAY_QUARTERS}
            x2={(minute / DAY_MINUTES) * REPLAY_QUARTERS}
            y1="0"
            y2={HEIGHT}
        />
    </svg>
    <input
        type="range"
        min="0"
        max={DAY_MINUTES}
        step="1"
        value={minute}
        aria-label="Time of day"
        aria-valuetext={label}
        oninput={(e) => onScrub(+e.currentTarget.value)}
    />
    <div class="hours" aria-hidden="true">
        {#each HOURS as h (h)}
            <span class:first={h === 0} class:last={h === 24} style:left="{(h / 24) * 100}%">
                {wallHour(h)}
            </span>
        {/each}
    </div>
</div>

<style>
    .strip {
        position: relative;
        padding-bottom: 18px;
        border-radius: var(--radius-sm);
    }

    .strip:focus-within {
        outline: 2px solid hsl(var(--ring) / 0.7);
        outline-offset: 4px;
    }

    svg {
        display: block;
        width: 100%;
        height: 40px;
    }

    rect {
        fill: var(--module-fill);
    }

    g.ahead {
        opacity: 0.35;
    }

    .asleep {
        fill: none;
        stroke: var(--module-peak);
        stroke-width: 1.5;
        vector-effect: non-scaling-stroke;
    }

    .playhead {
        stroke: hsl(var(--foreground));
        stroke-width: 1.5;
        vector-effect: non-scaling-stroke;
    }

    /* The whole strip is the scrubber: the range sits over it, unseen, so the
       pointer and the keyboard both drive the clock. */
    input {
        position: absolute;
        inset: 0 0 18px 0;
        width: 100%;
        height: 40px;
        margin: 0;
        opacity: 0;
        cursor: ew-resize;
    }

    .hours {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 14px;
    }

    .hours span {
        position: absolute;
        transform: translateX(-50%);
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }

    .hours span.first {
        transform: none;
    }

    .hours span.last {
        transform: translateX(-100%);
    }
</style>
