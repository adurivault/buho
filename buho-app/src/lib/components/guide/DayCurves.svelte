<script lang="ts" module>
    export interface DayCurve {
        id: string;
        label: string;
        unit: string;
        /** In time order. */
        points: Array<{ minute: number; value: number }>;
    }
</script>

<script lang="ts">
    /**
     * One day of a few signals, each on its own band, midnight to midnight on
     * one shared clock: the readings a watch took that day, joined where they
     * follow each other and broken where it wrote nothing.
     *
     * Hovering reads every band at once at that minute, so a rise in one can
     * be set against the others.
     */
    interface Props {
        curves: DayCurve[];
        label: string;
    }

    let { curves, label }: Props = $props();

    const BAND = 78;
    const GAP = 14;
    const AXIS = 24;
    const MARGIN_LEFT = 44;
    const MARGIN_RIGHT = 10;
    /** Readings further apart than this are not joined: the watch wrote nothing between. */
    const BREAK_MINUTES = 20;
    /** How far from the pointer a reading may be and still be read out. */
    const REACH_MINUTES = 10;

    let width = $state(0);
    let pointer = $state<number | null>(null);

    const plotWidth = $derived(Math.max(0, width - MARGIN_LEFT - MARGIN_RIGHT));
    const height = $derived(curves.length * (BAND + GAP) + AXIS);
    const xOf = (minute: number) =>
        MARGIN_LEFT + (Math.max(0, Math.min(1440, minute)) / 1440) * plotWidth;

    const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

    interface Band {
        curve: DayCurve;
        top: number;
        low: number;
        high: number;
        paths: string[];
    }

    const bands = $derived<Band[]>(
        curves.map((curve, index) => {
            const top = index * (BAND + GAP);
            const values = curve.points.map((point) => point.value);
            const low = values.length ? Math.min(...values) : 0;
            const high = values.length ? Math.max(...values) : 1;
            const span = high - low || 1;
            const yOf = (value: number) => top + BAND - ((value - low) / span) * (BAND - 8) - 4;
            const paths: string[] = [];
            let current = '';
            let previous: number | null = null;
            for (const point of curve.points) {
                const joined = previous !== null && point.minute - previous <= BREAK_MINUTES;
                const step = `${xOf(point.minute).toFixed(1)},${yOf(point.value).toFixed(1)}`;
                if (joined) current += ` L${step}`;
                else {
                    if (current) paths.push(current);
                    current = `M${step}`;
                }
                previous = point.minute;
            }
            if (current) paths.push(current);
            return { curve, top, low, high, paths };
        })
    );

    /** Each band's reading nearest the pointer, if one is close enough. */
    const readout = $derived.by(() => {
        if (pointer === null) return [];
        const at = pointer;
        return curves.map((curve) => {
            let best: { minute: number; value: number } | null = null;
            for (const point of curve.points) {
                if (!best || Math.abs(point.minute - at) < Math.abs(best.minute - at)) best = point;
            }
            return best && Math.abs(best.minute - at) <= REACH_MINUTES
                ? { curve, value: best.value }
                : { curve, value: null };
        });
    });

    const clock = (minute: number) => {
        const whole = Math.round(minute);
        return `${String(Math.floor(whole / 60) % 24).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
    };

    function onPointerMove(event: PointerEvent) {
        const box = (event.currentTarget as SVGElement).getBoundingClientRect();
        const x = event.clientX - box.left - MARGIN_LEFT;
        pointer = plotWidth > 0 && x >= 0 && x <= plotWidth ? (x / plotWidth) * 1440 : null;
    }

    const format = (value: number) => (Math.round(value * 10) / 10).toLocaleString();
    const tooltipLeft = $derived(
        pointer === null ? 0 : Math.max(0, Math.min(width - 200, xOf(pointer) - 100))
    );
</script>

<div class="day-curves" bind:clientWidth={width}>
    <svg
        width={width || undefined}
        {height}
        viewBox="0 0 {width || 1} {height}"
        role="img"
        aria-label={label}
        onpointermove={onPointerMove}
        onpointerleave={() => (pointer = null)}
    >
        {#each bands as band (band.curve.id)}
            <rect
                class="track"
                x={MARGIN_LEFT}
                y={band.top}
                width={plotWidth}
                height={BAND}
                rx="4"
            />
            <text class="band-label" x={MARGIN_LEFT - 6} y={band.top + 12} text-anchor="end">
                {format(band.high)}
            </text>
            <text class="band-label" x={MARGIN_LEFT - 6} y={band.top + BAND - 2} text-anchor="end">
                {format(band.low)}
            </text>
            <text class="band-title" x={MARGIN_LEFT + 6} y={band.top + 14}>
                {band.curve.label}{band.curve.unit ? `, ${band.curve.unit}` : ''}
            </text>
            {#each band.paths as path, index (index)}
                <path class="curve" d={path} />
            {/each}
        {/each}
        {#each HOURS as hour (hour)}
            <line
                class="hour"
                x1={xOf(hour * 60)}
                x2={xOf(hour * 60)}
                y1={0}
                y2={height - AXIS + 4}
            />
            <text
                class="hour-label"
                x={xOf(hour * 60)}
                y={height - 6}
                text-anchor={hour === 0 ? 'start' : hour === 24 ? 'end' : 'middle'}
            >
                {String(hour).padStart(2, '0')}:00
            </text>
        {/each}
        {#if pointer !== null}
            <line
                class="pointer"
                x1={xOf(pointer)}
                x2={xOf(pointer)}
                y1={0}
                y2={height - AXIS + 4}
            />
        {/if}
    </svg>

    {#if pointer !== null}
        <div class="chart-tooltip" style:left="{tooltipLeft}px" style:top="{height + 4}px">
            <strong>{clock(pointer)}</strong>
            {#each readout as line (line.curve.id)}
                <span>
                    {line.curve.label}: {line.value === null
                        ? '—'
                        : `${format(line.value)} ${line.curve.unit}`.trim()}
                </span>
            {/each}
        </div>
    {/if}
</div>

<style>
    .day-curves {
        position: relative;
        width: 100%;
    }

    svg {
        display: block;
        cursor: crosshair;
    }

    .track {
        fill: var(--chart-grid);
        fill-opacity: 0.25;
    }

    .hour {
        stroke: var(--chart-grid);
        stroke-width: 1;
    }

    .hour-label,
    .band-label {
        fill: var(--chart-muted);
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
    }

    .band-title {
        fill: var(--chart-ink);
        font-size: var(--text-label);
        font-weight: 600;
    }

    .curve {
        fill: none;
        stroke: var(--module-peak);
        stroke-width: 1.5;
        stroke-linejoin: round;
    }

    .pointer {
        stroke: var(--chart-ink);
        stroke-width: 1;
        stroke-opacity: 0.6;
    }

    .chart-tooltip {
        position: absolute;
        width: 200px;
        pointer-events: none;
    }
</style>
