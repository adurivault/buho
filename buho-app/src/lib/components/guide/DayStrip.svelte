<script lang="ts">
    import { colorAt } from '#lib/visualizations/healthRamp.ts';
    import type { ColorStop } from '#lib/visualizations/signalGrid.ts';

    /**
     * One day of one signal as a strip of colour: each slot painted by its
     * reading instead of drawn at its height. It keeps the clock and margins of
     * the day's curve (`DayCurves`), so the two line up when stacked.
     */
    interface Props {
        /** Slot averages, in order; a slot with no reading stays blank. */
        slots: Array<{ slot: number; value: number }>;
        slotMinutes: number;
        stops: ColorStop[];
        label: string;
        formatValue: (value: number) => string;
    }

    let { slots, slotMinutes, stops, label, formatValue }: Props = $props();

    const MARGIN_LEFT = 44;
    const MARGIN_RIGHT = 10;
    const STRIP = 30;
    const AXIS = 22;
    const LEGEND = 34;
    const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];

    let width = $state(0);

    const plotWidth = $derived(Math.max(0, width - MARGIN_LEFT - MARGIN_RIGHT));
    const xOf = (minute: number) => MARGIN_LEFT + (minute / 1440) * plotWidth;
    const color = $derived(colorAt(stops));
    const slotWidth = $derived((plotWidth * slotMinutes) / 1440);
    const low = $derived(stops[0]?.value ?? 0);
    const high = $derived(stops[stops.length - 1]?.value ?? 1);
    const gradientId = `strip-ramp-${Math.random().toString(36).slice(2, 8)}`;

    const clock = (minute: number) =>
        `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
</script>

<div class="strip" bind:clientWidth={width}>
    {#if width > 0}
        <svg {width} height={STRIP + AXIS + LEGEND} role="img" aria-label={label}>
            <defs>
                <linearGradient id={gradientId}>
                    {#each stops as stop, index (index)}
                        <stop
                            offset={high > low ? (stop.value - low) / (high - low) : 0}
                            stop-color={stop.color}
                        />
                    {/each}
                </linearGradient>
            </defs>
            <rect class="empty" x={MARGIN_LEFT} y="0" width={plotWidth} height={STRIP} rx="3" />
            {#each slots as slot (slot.slot)}
                <rect
                    x={xOf(slot.slot * slotMinutes)}
                    y="0"
                    width={slotWidth + 0.5}
                    height={STRIP}
                    fill={color(slot.value)}
                >
                    <title>{clock(slot.slot * slotMinutes)} · {formatValue(slot.value)}</title>
                </rect>
            {/each}
            {#each HOURS as hour (hour)}
                <text class="hour" x={xOf(hour * 60)} y={STRIP + 16}>
                    {String(hour).padStart(2, '0')}
                </text>
            {/each}
            <rect
                x={MARGIN_LEFT}
                y={STRIP + AXIS + 6}
                width={Math.min(180, plotWidth)}
                height="8"
                rx="4"
                fill="url(#{gradientId})"
            />
            <text class="legend" x={MARGIN_LEFT} y={STRIP + AXIS + 28}>{formatValue(low)}</text>
            <text
                class="legend end"
                x={MARGIN_LEFT + Math.min(180, plotWidth)}
                y={STRIP + AXIS + 28}
            >
                {formatValue(high)}
            </text>
        </svg>
    {/if}
</div>

<style>
    .strip {
        width: 100%;
    }

    svg {
        display: block;
        overflow: visible;
    }

    .empty {
        fill: var(--chart-grid);
    }

    .hour {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        text-anchor: middle;
        fill: var(--chart-muted);
    }

    .legend {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        fill: var(--chart-muted);
    }

    .legend.end {
        text-anchor: end;
    }
</style>
