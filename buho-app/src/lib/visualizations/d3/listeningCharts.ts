import * as d3 from 'd3';
import type { HourWeekdayCell } from '#lib/data/queries/temporalQueries.ts';
import type { Measure } from '#lib/data/sql/measure.ts';
import { formatMeasure, measureAxisLabel } from '#lib/utils/measure.ts';
import {
    CHART,
    MARK,
    bottomAxis,
    createChart,
    emptyChart,
    leftAxis,
    rampLegend,
    sequentialRamp,
} from './chart';

/** Indexed by DuckDB's DAYOFWEEK, where 0 is Sunday. */
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Monday-first, the way a week reads. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const HOURS = d3.range(24);

/**
 * A stepped colour scale over the values actually drawn: quantiles, so each
 * step holds as many cells as the next and a single huge day doesn't wash the
 * rest of the chart into the first step.
 */
function quantileFill(values: number[], ramp: string[]) {
    return d3.scaleQuantile<string>().domain(values).range(ramp);
}

/**
 * Weekday × hour heatmap: the constellation with its calendar axis folded away,
 * so a habit that repeats every week piles into one cell instead of spreading
 * across years.
 */
export function listeningClockChart(
    data: HourWeekdayCell[],
    options: { width?: number; measure?: Measure } = {}
): HTMLElement {
    if (data.length === 0) return emptyChart('No listening in this range.', 260);

    const { width = 900, measure = 'minutes' } = options;
    // Both numbers are on every cell — the query counts them in one pass — so
    // the measure only picks which one the colour is scaled by.
    const valueOf = (d: HourWeekdayCell) => (measure === 'plays' ? d.plays : d.minutes);
    const ramp = sequentialRamp('listening');
    const positive = data.map(valueOf).filter((v) => v > 0);
    const fill = quantileFill(positive, ramp);

    const chart = createChart({
        width,
        height: 280,
        margin: { top: 4, right: 8, bottom: 40, left: 40 },
        label: 'Listening by weekday and hour',
        legend: rampLegend({
            title: measureAxisLabel(measure),
            colors: ramp,
            thresholds: fill.quantiles(),
        }),
    });

    const x = d3.scaleBand<number>().domain(HOURS).range([0, chart.innerWidth]);
    const y = d3.scaleBand<number>().domain(WEEK_ORDER).range([0, chart.innerHeight]);

    bottomAxis(
        chart,
        d3
            .axisBottom(x)
            .tickValues(HOURS.filter((h) => h % 3 === 0))
            .tickFormat((h) => String(h)),
        { label: 'Hour of day' }
    );
    leftAxis(
        chart,
        d3.axisLeft(y).tickFormat((d) => DAY_LABELS[d] ?? '')
    );

    const byCell = new Map(data.map((d) => [`${d.dow}:${d.hour}`, d]));
    const slots = WEEK_ORDER.flatMap((dow) => HOURS.map((hour) => ({ dow, hour })));

    chart.plot
        .append('g')
        .selectAll('rect')
        .data(slots)
        .join('rect')
        .attr('x', (d) => (x(d.hour) ?? 0) + 1)
        .attr('y', (d) => (y(d.dow) ?? 0) + 1)
        .attr('width', Math.max(0, x.bandwidth() - MARK.gap))
        .attr('height', Math.max(0, y.bandwidth() - MARK.gap))
        .attr('rx', 3)
        .attr('fill', (d) => {
            const cell = byCell.get(`${d.dow}:${d.hour}`);
            const value = cell ? valueOf(cell) : 0;
            return value > 0 ? fill(value) : CHART.grid;
        })
        .on('pointermove', (event: PointerEvent, d) => {
            const cell = byCell.get(`${d.dow}:${d.hour}`);
            chart.tooltip.show(
                event,
                `${DAY_LABELS[d.dow] ?? ''} ${String(d.hour).padStart(2, '0')}:00`,
                [formatMeasure(measure, cell ? valueOf(cell) : 0)]
            );
        })
        .on('pointerleave', () => chart.tooltip.hide());

    return chart.root;
}
