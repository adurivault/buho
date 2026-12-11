<script lang="ts">
    import {
        area,
        curveBasis,
        max,
        min,
        scaleLinear,
        stack,
        stackOffsetWiggle,
        stackOrderInsideOut,
    } from 'd3';
    import type { OriginSeries } from '#lib/visualizations/photosGuide.ts';
    import { stickyColor } from '#lib/utils/dimensionColors.ts';

    /**
     * The apps that added the pictures, as a stream: one layer per app, as
     * thick each month as the pictures it added, the layers balanced around a
     * moving centre line so none of them sits on a flat floor. Hover a month
     * to read it; hover an app, in the stream or the legend, to bring it
     * forward, and click it in the legend to keep it there.
     */
    interface Props {
        series: OriginSeries;
    }

    let { series }: Props = $props();

    const HEIGHT = 300;
    const AXIS = 22;

    let width = $state(0);
    let focus = $state<string | null>(null);
    let pinned = $state<string | null>(null);
    let monthAt = $state<number | null>(null);

    const active = $derived(focus ?? pinned);

    // Read inside a derived, so a theme toggle repaints the layers.
    const colors = $derived(new Map(series.keys.map((key) => [key, stickyColor('fOrigin', key)])));

    const layers = $derived(
        stack<Record<string, number>>()
            .keys(series.keys)
            .offset(stackOffsetWiggle)
            .order(stackOrderInsideOut)(series.rows)
    );

    const x = $derived(
        scaleLinear()
            .domain([0, Math.max(1, series.months.length - 1)])
            .range([0, Math.max(0, width)])
    );
    const y = $derived.by(() => {
        const lo = min(layers, (layer) => min(layer, (point) => point[0])) ?? 0;
        const hi = max(layers, (layer) => max(layer, (point) => point[1])) ?? 1;
        return scaleLinear()
            .domain([lo, hi === lo ? lo + 1 : hi])
            .range([HEIGHT - AXIS - 4, 4]);
    });

    const shape = $derived(
        area<[number, number] & { data: Record<string, number> }>()
            .x((_, i) => x(i))
            .y0((point) => y(point[0]))
            .y1((point) => y(point[1]))
            .curve(curveBasis)
    );

    /** A tick each January, thinned so the labels never touch. */
    const yearTicks = $derived.by(() => {
        const januaries = series.months
            .map((month, i) => ({ month, i }))
            .filter(({ month }) => month.endsWith('-01'));
        const every = Math.max(1, Math.ceil((januaries.length * 44) / Math.max(1, width)));
        return januaries.filter((_, i) => i % every === 0);
    });

    function pointer(event: PointerEvent) {
        const box = (event.currentTarget as SVGElement).getBoundingClientRect();
        const i = Math.round(x.invert(event.clientX - box.left));
        monthAt = Math.max(0, Math.min(series.months.length - 1, i));
    }

    const monthRow = $derived(monthAt === null ? null : series.rows[monthAt]);
    const monthTotal = $derived(
        monthRow ? series.keys.reduce((sum, key) => sum + (monthRow[key] ?? 0), 0) : 0
    );
    const monthLabel = (month: string) =>
        new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    const tooltipLeft = $derived(
        monthAt === null ? 0 : Math.max(0, Math.min(width - 200, x(monthAt) + 12))
    );
</script>

<div class="stream" bind:clientWidth={width}>
    <ul class="chart-legend legend" aria-label="Apps">
        {#each series.totals as total (total.origin)}
            <li>
                <button
                    type="button"
                    class="chart-legend-item"
                    class:dim={active !== null && active !== total.origin}
                    aria-pressed={pinned === total.origin}
                    onclick={() => (pinned = pinned === total.origin ? null : total.origin)}
                    onpointerenter={() => (focus = total.origin)}
                    onpointerleave={() => (focus = null)}
                >
                    <span class="chart-legend-swatch" style:background={colors.get(total.origin)}
                    ></span>
                    {total.origin}
                    <span class="count">{total.items.toLocaleString()}</span>
                </button>
            </li>
        {/each}
    </ul>

    {#if width > 0}
        <svg
            class="chart-svg"
            {width}
            height={HEIGHT}
            viewBox="0 0 {width} {HEIGHT}"
            role="img"
            aria-label="Pictures added each month, by app"
            onpointermove={pointer}
            onpointerleave={() => {
                monthAt = null;
                focus = null;
            }}
        >
            {#each layers as layer (layer.key)}
                <path
                    class="layer"
                    class:dim={active !== null && active !== layer.key}
                    d={shape(layer as never) ?? ''}
                    fill={colors.get(layer.key)}
                    onpointerenter={() => (focus = layer.key)}
                    role="presentation"
                />
            {/each}
            {#each yearTicks as tick (tick.month)}
                <line
                    class="tick"
                    x1={x(tick.i)}
                    x2={x(tick.i)}
                    y1={HEIGHT - AXIS}
                    y2={HEIGHT - AXIS + 5}
                />
                <text x={x(tick.i)} y={HEIGHT - 4} text-anchor="middle" fill="currentColor">
                    {tick.month.slice(0, 4)}
                </text>
            {/each}
            {#if monthAt !== null}
                <line class="guide" x1={x(monthAt)} x2={x(monthAt)} y1={0} y2={HEIGHT - AXIS} />
            {/if}
        </svg>

        {#if monthRow && monthAt !== null}
            <div class="chart-tooltip" style:left="{tooltipLeft}px" style:top="56px">
                <strong>{monthLabel(series.months[monthAt])}</strong>
                <span>
                    {monthTotal.toLocaleString()}
                    {monthTotal === 1 ? 'picture' : 'pictures'}
                </span>
                {#each series.keys.filter((key) => (monthRow[key] ?? 0) > 0) as key (key)}
                    <span class="row" class:em={key === active}>
                        <i style:background={colors.get(key)}></i>{key}
                        <b>{monthRow[key].toLocaleString()}</b>
                    </span>
                {/each}
            </div>
        {/if}
    {/if}
</div>

<style>
    .stream {
        position: relative;
        width: 100%;
    }

    .legend {
        margin: 0 0 0.75rem;
        padding: 0;
        list-style: none;
    }

    .legend button {
        padding: 0.15rem 0.45rem;
        border: 1px solid transparent;
        border-radius: var(--radius-pill);
        background: none;
        font: inherit;
        color: inherit;
        cursor: pointer;
        transition: opacity 0.15s;
    }

    .legend button[aria-pressed='true'] {
        border-color: hsl(var(--border-strong));
    }

    .legend button.dim {
        opacity: 0.4;
    }

    .count {
        color: var(--chart-muted);
        font-variant-numeric: tabular-nums;
    }

    svg {
        cursor: crosshair;
    }

    .layer {
        stroke: var(--chart-surface);
        stroke-width: 0.75;
        transition: opacity 0.15s;
    }

    .layer.dim {
        opacity: 0.18;
    }

    .tick {
        stroke: var(--chart-axis);
    }

    .guide {
        stroke: var(--chart-ink);
        stroke-width: 1;
        stroke-dasharray: 2 3;
        pointer-events: none;
    }

    .chart-tooltip {
        width: 200px;
    }

    .row {
        display: grid;
        grid-template-columns: 10px 1fr auto;
        align-items: center;
        gap: 0.35rem;
    }

    .row i {
        width: 8px;
        height: 8px;
        border-radius: 2px;
    }

    .row b {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--foreground));
    }

    .row.em {
        color: hsl(var(--foreground));
    }
</style>
