import * as d3 from 'd3';
import type { ModuleId } from '#lib/data/modules.ts';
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

/** One weekday and hour, and what was counted in it. */
export interface WeekHourCell {
    /** 0 is Sunday, as DuckDB's DAYOFWEEK counts. */
    dow: number;
    /** 0–23. */
    hour: number;
    value: number;
}

/** Indexed by DuckDB's DAYOFWEEK, where 0 is Sunday. */
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The same, written out, for a sentence. */
export const WEEKDAY_NAMES = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
] as const;

/** The cell counted the most, the first one on a tie; null when nothing was counted. */
export function peakCell<T extends WeekHourCell>(cells: T[]): T | null {
    let best: T | null = null;
    for (const cell of cells) if (cell.value > 0 && (!best || cell.value > best.value)) best = cell;
    return best;
}

/** "21:00", the hour a cell starts at. */
export const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** Monday-first, the way a week reads. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const HOURS = d3.range(24);

/**
 * Weekday × hour heatmap: the constellation with its calendar axis folded away,
 * so a habit that repeats every week piles into one cell instead of spreading
 * across years.
 *
 * The colour steps are quantiles of the values drawn, so each step holds as
 * many cells as the next and a single huge hour doesn't wash the rest of the
 * chart into the first step.
 */
export function weekHourChart(
    cells: WeekHourCell[],
    options: {
        module: ModuleId;
        /** The chart's accessible name. */
        label: string;
        /** Over the colour steps: what a cell counts. */
        legend: string;
        format: (value: number) => string;
        /** Shown in place of the chart when there is no cell. */
        empty: string;
        width?: number;
    }
): HTMLElement {
    const { module, label, legend, format, empty, width = 900 } = options;
    if (cells.length === 0) return emptyChart(empty, 260);

    const ramp = sequentialRamp(module);
    const fill = d3
        .scaleQuantile<string>()
        .domain(cells.map((cell) => cell.value).filter((value) => value > 0))
        .range(ramp);

    const chart = createChart({
        width,
        height: 280,
        margin: { top: 4, right: 8, bottom: 40, left: 40 },
        label,
        legend: rampLegend({ title: legend, colors: ramp, thresholds: fill.quantiles() }),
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

    const byCell = new Map(cells.map((cell) => [`${cell.dow}:${cell.hour}`, cell.value]));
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
            const value = byCell.get(`${d.dow}:${d.hour}`) ?? 0;
            return value > 0 ? fill(value) : CHART.grid;
        })
        .on('pointermove', (event: PointerEvent, d) => {
            chart.tooltip.show(
                event,
                `${DAY_LABELS[d.dow] ?? ''} ${String(d.hour).padStart(2, '0')}:00`,
                [format(byCell.get(`${d.dow}:${d.hour}`) ?? 0)]
            );
        })
        .on('pointerleave', () => chart.tooltip.hide());

    return chart.root;
}
