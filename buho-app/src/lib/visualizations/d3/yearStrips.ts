import * as d3 from 'd3';
import type { ModuleId } from '#lib/data/modules.ts';
import { CHART, createChart, emptyChart, formatTick, rampLegend, sequentialRamp } from './chart';

/** One day's value: minutes of listening, kilometres travelled… */
export interface DayValue {
    /** `YYYY-MM-DD`. */
    date: string;
    value: number;
}

const STRIP_HEIGHT = 18;
const STRIP_GAP = 6;

/**
 * Every day as a thin column, one row per year: a calendar pressed flat, so ten
 * years take the height one year takes as a grid, and a summer or a quiet
 * spring lines up with the same weeks of the other years.
 */
export function yearStripsChart(
    data: DayValue[],
    options: {
        width?: number;
        /** Whose colours. */
        module: ModuleId;
        /** The legend's title, with its unit: "Minutes / day". */
        legend: string;
        /** A day's value as the tooltip reads it. */
        format: (value: number) => string;
        /** Makes the days clickable: called with the `YYYY-MM-DD` clicked. */
        onPick?: (date: string) => void;
        /** The picked day, outlined. */
        selected?: string | null;
    }
): HTMLElement {
    const days = data
        .filter((day) => day.value > 0)
        .map((day) => ({ date: new Date(`${day.date}T00:00:00Z`), value: day.value }))
        .filter((day) => !Number.isNaN(day.date.getTime()));
    if (days.length === 0) return emptyChart('Nothing to lay out by day.', 200);

    const { width = 860, module, legend, format, onPick, selected = null } = options;
    const dayKey = d3.utcFormat('%Y-%m-%d');
    const [first, last] = d3.extent(days, (day) => day.date.getUTCFullYear()) as [number, number];
    const years = d3.range(first, last + 1);
    const ramp = sequentialRamp(module);
    const fill = d3
        .scaleQuantile<string>()
        .domain(days.map((day) => day.value))
        .range(ramp);

    const margin = { top: 24, right: 8, bottom: 4, left: 44 };
    const chart = createChart({
        width,
        height: margin.top + margin.bottom + years.length * (STRIP_HEIGHT + STRIP_GAP) - STRIP_GAP,
        margin,
        label: 'One row per year, one column per day',
        // The legend's title carries the unit, so its steps are bare numbers:
        // with the unit on each, neighbouring labels run into one another.
        legend: rampLegend({
            title: legend,
            colors: ramp,
            thresholds: fill.quantiles(),
            format: formatTick,
        }),
    });

    const x = d3.scaleLinear().domain([0, 366]).range([0, chart.innerWidth]);
    const dayWidth = Math.max(1, x(1) - x(0));
    const dayOfYear = (date: Date) => d3.utcDay.count(d3.utcYear(date), date);
    const dayLabel = (date: Date) =>
        date.toLocaleDateString(undefined, {
            weekday: 'short',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });

    // Month initials over a common year; a leap day shifts the rest of its year by one column.
    const reference = d3.utcMonths(new Date(Date.UTC(2001, 0, 1)), new Date(Date.UTC(2002, 0, 1)));
    chart.plot
        .append('g')
        .selectAll('text')
        .data(reference)
        .join('text')
        .attr('x', (month) => x(dayOfYear(month)))
        .attr('y', -9)
        .attr('fill', 'currentColor')
        .text((month) => d3.utcFormat('%b')(month));

    const byYear = d3.group(days, (day) => day.date.getUTCFullYear());
    years.forEach((year, index) => {
        const row = chart.plot
            .append('g')
            .attr('transform', `translate(0,${index * (STRIP_HEIGHT + STRIP_GAP)})`);
        row.append('text')
            .attr('x', -8)
            .attr('y', STRIP_HEIGHT / 2)
            .attr('dy', '0.32em')
            .attr('text-anchor', 'end')
            .attr('fill', 'currentColor')
            .text(year);
        row.append('rect')
            .attr('width', chart.innerWidth)
            .attr('height', STRIP_HEIGHT)
            .attr('rx', 3)
            .attr('fill', CHART.grid)
            .attr('fill-opacity', 0.35);
        row.append('g')
            .selectAll('rect')
            .data(byYear.get(year) ?? [])
            .join('rect')
            .attr('x', (day) => x(dayOfYear(day.date)))
            .attr('width', dayWidth)
            .attr('height', STRIP_HEIGHT)
            .attr('fill', (day) => fill(day.value))
            .style('cursor', () => (onPick ? 'pointer' : null))
            .on('pointermove', (event: PointerEvent, day) =>
                chart.tooltip.show(
                    event,
                    dayLabel(day.date),
                    onPick ? [format(day.value), 'Click to open this day'] : [format(day.value)]
                )
            )
            .on('pointerleave', () => chart.tooltip.hide())
            .on('click', (_event: MouseEvent, day) => onPick?.(dayKey(day.date)));

        const picked = selected ? new Date(`${selected}T00:00:00Z`) : null;
        if (picked && picked.getUTCFullYear() === year) {
            row.append('rect')
                .attr('x', x(dayOfYear(picked)) - 2)
                .attr('y', -3)
                .attr('width', dayWidth + 4)
                .attr('height', STRIP_HEIGHT + 6)
                .attr('rx', 2)
                .attr('fill', 'none')
                .attr('stroke', CHART.ink)
                .attr('stroke-width', 1.5)
                .attr('pointer-events', 'none');
        }
    });

    return chart.root;
}
