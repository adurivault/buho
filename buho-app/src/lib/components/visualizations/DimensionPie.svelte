<script lang="ts">
    import * as d3 from 'd3';
    import type { DimensionSlice } from '#lib/explorer/crossfilter.ts';
    import { stickyColor } from '#lib/utils/dimensionColors.ts';
    import { trackControl } from '#lib/analytics.ts';
    import { placeTooltip } from '#lib/visualizations/tooltip.ts';

    interface Props {
        title: string;
        /** Its filter key, which gives each value its colour. */
        filterKey: string;
        slices: DimensionSlice[];
        size: number;
        /** How a value reads, where the stored one isn't presentable. */
        format?: (value: string) => string;
        formatValue: (amount: number) => string;
        /** Currently selected value (null = none). */
        selectedValue: string | null;
        /** Select a value, or drop the selection with null. */
        onSelect: (value: string | null) => void;
        /** Whether the constellation is painted by this dimension. */
        colorByActive: boolean;
        onToggleColorBy: () => void;
    }

    let {
        title,
        filterKey,
        slices,
        size,
        format = (value) => value,
        formatValue,
        selectedValue,
        onSelect,
        colorByActive,
        onToggleColorBy,
    }: Props = $props();

    let svgEl = $state<SVGSVGElement>();
    let hostEl = $state<HTMLDivElement>();
    let tooltip = $state({ visible: false, x: 0, y: 0, label: '', value: '' });

    function toggle(value: string) {
        if (value === 'Other') return; // not filterable
        onSelect(selectedValue === value ? null : value);
    }

    function positionTooltip(event: PointerEvent) {
        Object.assign(tooltip, placeTooltip(event, hostEl));
    }

    function render() {
        if (!svgEl) return;
        const svg = d3.select(svgEl);
        svg.selectAll('*').remove();
        if (slices.length === 0) return;

        const radius = size / 2;
        const selected = selectedValue;

        const fill = (s: DimensionSlice) => stickyColor(filterKey, s.value);

        const pie = d3
            .pie<DimensionSlice>()
            .sort(null)
            .value((d) => d.amount);
        const arc = d3
            .arc<d3.PieArcDatum<DimensionSlice>>()
            .innerRadius(radius * 0.55)
            .outerRadius(radius - 1)
            .padAngle(0.012);

        svg.attr('viewBox', [-radius, -radius, size, size])
            .attr('width', size)
            .attr('height', size);

        svg.append('g')
            .selectAll('path')
            .data(pie(slices))
            .join('path')
            .attr('d', arc)
            .attr('fill', (d) => fill(d.data))
            .attr('fill-opacity', (d) => (selected && d.data.value !== selected ? 0.18 : 0.9))
            .style('cursor', (d) => (d.data.value === 'Other' ? 'default' : 'pointer'))
            .on('click', (_event, d) => toggle(d.data.value))
            .on('pointerenter', (event, d) => {
                tooltip.label = format(d.data.value);
                tooltip.value = formatValue(d.data.amount);
                tooltip.visible = true;
                positionTooltip(event as PointerEvent);
            })
            .on('pointermove', (event) => positionTooltip(event as PointerEvent))
            .on('pointerleave', () => (tooltip.visible = false));
    }

    $effect(() => {
        const _slices = slices;
        const _selected = selectedValue;
        const _size = size;
        render();
    });
</script>

<div class="pie" bind:this={hostEl}>
    <svg bind:this={svgEl}></svg>
    <button
        class="pie-label"
        class:active={colorByActive}
        type="button"
        role="radio"
        aria-checked={colorByActive}
        aria-label="Color the constellation by {title}"
        title="Color the constellation by this dimension"
        onclick={() => {
            trackControl('dimension-pie', 'color-by', filterKey);
            onToggleColorBy();
        }}
    >
        <span class="color-by-btn"></span>
        <span class="pie-title">{title}</span>
    </button>
    {#if tooltip.visible}
        <div class="chart-tooltip" style={`left:${tooltip.x}px; top:${tooltip.y}px;`}>
            <strong>{tooltip.label}</strong>
            <span>{tooltip.value}</span>
        </div>
    {/if}
</div>

<style>
    .pie {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.35rem;
    }

    .pie-title {
        font-size: var(--text-label);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: hsl(var(--muted-foreground));
        white-space: nowrap;
    }

    .pie-label {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        border: none;
        background: transparent;
        padding: 0;
        margin: 0;
        font: inherit;
        cursor: pointer;
    }

    .pie-label .pie-title {
        transition: color 0.16s ease;
    }

    .pie-label:hover .pie-title,
    .pie-label.active .pie-title {
        color: var(--module-accent);
    }

    .color-by-btn {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 16px;
        height: 16px;
        padding: 0;
        border: 1.5px solid hsl(var(--muted-foreground));
        border-radius: 50%;
        background: color-mix(in srgb, hsl(var(--card)) 86%, black 14%);
        cursor: pointer;
        transition:
            border-color 0.16s ease,
            background-color 0.16s ease;
    }

    .color-by-btn::after {
        content: '';
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: color-mix(in srgb, hsl(var(--muted-foreground)) 55%, transparent);
        transition:
            background-color 0.16s ease,
            transform 0.16s ease;
    }

    .pie-label:hover .color-by-btn {
        border-color: var(--module-accent);
    }

    .pie-label:hover .color-by-btn::after {
        background: color-mix(in srgb, var(--module-accent) 70%, transparent);
    }

    .pie-label.active .color-by-btn {
        border-color: var(--module-accent);
    }

    .pie-label.active .color-by-btn::after {
        background: var(--module-accent);
        transform: scale(1.05);
    }
</style>
