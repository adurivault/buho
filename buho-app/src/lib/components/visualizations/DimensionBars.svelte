<script lang="ts">
    import type { Histogram } from '#lib/explorer/explorer.svelte.ts';
    import {
        barsLabel,
        barsOfRange,
        barTicks,
        heightOf,
        rangeOfBars,
        type NumericFormat,
    } from '#lib/explorer/numeric.ts';
    import type { NumericRange } from '#lib/types/filters.ts';
    import DimensionLabel from './DimensionLabel.svelte';

    /**
     * A numeric dimension as a small bar chart, next to the pies of the others.
     * A click keeps one bar, a drag every bar it crosses; a click inside what is
     * kept lets it go.
     */
    interface Props {
        title: string;
        filterKey: string;
        histogram: Histogram;
        /** How a reading is written, and the ticks to put under the bars. */
        format: NumericFormat;
        /** What to say of the points without a reading, after how much they weigh. */
        missingLabel?: string;
        /** The height of the bars and their ticks: that of the pies beside them. */
        size: number;
        formatValue: (amount: number) => string;
        /** The range in force, or null. */
        range: NumericRange | null;
        onSelect: (range: NumericRange | null) => void;
        /** The bars' colours while they paint the constellation, lowest first. */
        colors: string[] | null;
        onToggleColorBy: () => void;
    }

    let {
        title,
        filterKey,
        histogram,
        format,
        missingLabel = 'without a value',
        size,
        formatValue,
        range,
        onSelect,
        colors,
        onToggleColorBy,
    }: Props = $props();

    let plot = $state<HTMLDivElement>();
    let width = $state(0);
    let hovered = $state<number | null>(null);
    let drag = $state<{ from: number; to: number } | null>(null);

    const bars = $derived(histogram.bars);
    const amounts = $derived(histogram.amounts);
    const top = $derived(heightOf(amounts));
    const ticks = $derived(barTicks(bars, width, format));
    /** A hairline between the bars, where they are wide enough to spare it. */
    const gap = $derived(width / amounts.length >= 4 ? 1 : 0);

    const ordered = ({ from, to }: { from: number; to: number }): [number, number] => [
        Math.min(from, to),
        Math.max(from, to),
    ];
    const committed = $derived(range ? barsOfRange(bars, range) : null);
    /** The bars kept: the ones being dragged over, else the filter's. */
    const kept = $derived(drag ? ordered(drag) : committed);
    const isKept = (bar: number) => !kept || (bar >= kept[0] && bar <= kept[1]);

    /** What the tooltip is about: the run being dragged, or the bar under the pointer. */
    const tip = $derived.by(() => {
        const run = drag ? ordered(drag) : hovered === null ? null : [hovered, hovered];
        if (!run || run[1] >= amounts.length) return null;
        const [first, last] = run;
        let amount = 0;
        for (let bar = first; bar <= last; bar++) amount += amounts[bar];
        return {
            label: barsLabel(bars, first, last, format),
            amount,
            at: ((first + last + 1) / 2 / amounts.length) * 100,
        };
    });

    function barUnder(event: PointerEvent): number {
        const box = plot!.getBoundingClientRect();
        const bar = Math.floor(((event.clientX - box.left) / box.width) * amounts.length);
        return Math.max(0, Math.min(amounts.length - 1, bar));
    }

    const select = (first: number, last: number) => onSelect(rangeOfBars(bars, first, last));

    // The other views follow the drag, once per frame at most: each step marks
    // every point again.
    let frame = 0;
    function follow() {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (drag) select(...ordered(drag));
        });
    }
    $effect(() => () => cancelAnimationFrame(frame));

    function onPointerDown(event: PointerEvent) {
        if (event.button !== 0) return;
        plot!.setPointerCapture?.(event.pointerId);
        const bar = barUnder(event);
        drag = { from: bar, to: bar };
        swept = false;
    }

    /** Whether the drag left the bar it began on; a click doesn't. */
    let swept = false;

    function onPointerMove(event: PointerEvent) {
        const bar = barUnder(event);
        hovered = bar;
        if (!drag || bar === drag.to) return;
        swept = true;
        drag = { ...drag, to: bar };
        follow();
    }

    function onPointerUp() {
        if (!drag) return;
        const run = ordered(drag);
        const [bar] = run;
        const release = !swept && committed && bar >= committed[0] && bar <= committed[1];
        drag = null;
        if (release) onSelect(null);
        else select(...run);
    }
</script>

<div class="dimension" style:--size="{size}px">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="plot"
        data-dimension={filterKey}
        bind:this={plot}
        bind:clientWidth={width}
        style:gap="{gap}px"
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={() => (drag = null)}
        onpointerleave={() => (hovered = null)}
    >
        {#each amounts as amount, bar (bar)}
            <span class="slot" class:hovered={bar === hovered && !drag}>
                <span
                    class="bar"
                    class:out={!isKept(bar)}
                    class:cut={amount > top}
                    style:height="{top > 0 ? Math.min(1, amount / top) * 100 : 0}%"
                    style:min-height={amount > 0 ? '1px' : null}
                    style:background={colors?.[bar]}
                ></span>
            </span>
        {/each}
        {#if tip}
            <div
                class="chart-tooltip"
                style:left="{tip.at}%"
                style:transform="translateX(-{tip.at}%)"
            >
                <strong>{tip.label}</strong>
                <span>{formatValue(tip.amount)}</span>
                {#if histogram.missing > 0}
                    <span>{formatValue(histogram.missing)} {missingLabel}</span>
                {/if}
            </div>
        {/if}
    </div>
    <div class="ticks" aria-hidden="true">
        {#each ticks as tick (tick.label)}
            <span style:left="{tick.x}px">{tick.label}</span>
        {/each}
    </div>
    <DimensionLabel {title} {filterKey} active={colors !== null} onToggle={onToggleColorBy} />
</div>

<style>
    /* Wider than a pie, and the first to give way when the row runs short. */
    .dimension {
        --ticks: 0.95rem;
        flex: 1 1 calc(var(--size) * 1.15);
        min-width: 0;
        max-width: calc(var(--size) * 2.4);
        display: flex;
        flex-direction: column;
        align-items: center;
    }

    .plot {
        position: relative;
        display: flex;
        align-items: stretch;
        width: 100%;
        height: calc(var(--size) - var(--ticks));
        border-bottom: 1px solid var(--chart-axis);
        cursor: crosshair;
        touch-action: pan-y;
        user-select: none;
    }

    .slot {
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        align-items: flex-end;
    }

    .slot.hovered {
        background: color-mix(in srgb, hsl(var(--foreground)) 12%, transparent);
    }

    .bar {
        width: 100%;
        background: var(--module-fill);
    }

    .bar.out {
        opacity: 0.22;
    }

    /* A bar taller than the chart, with a break to say so. */
    .bar.cut {
        mask: linear-gradient(to bottom, black 5px, transparent 5px 8px, black 8px);
    }

    .chart-tooltip {
        bottom: calc(100% + 6px);
        width: max-content;
    }

    .ticks {
        position: relative;
        width: 100%;
        height: var(--ticks);
        margin-bottom: 0.35rem;
        font-size: var(--text-label);
        line-height: var(--ticks);
        font-variant-numeric: tabular-nums;
        color: hsl(var(--muted-foreground));
    }

    .ticks span {
        position: absolute;
        transform: translateX(-50%);
        white-space: nowrap;
    }
</style>
