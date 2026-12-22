import * as d3 from 'd3';
import {
    CHART,
    MARK,
    bottomAxis,
    createChart,
    emptyChart,
    hoverNearest,
    leftAxis,
    peakVar,
} from './chart';

type Scale = d3.ScaleLinear<number, number> | d3.ScaleTime<number, number>;

/** A figure every row carries, to put on either axis. */
export interface Metric<Row> {
    key: keyof Row;
    label: string;
    /** Epoch milliseconds, drawn on a time axis. */
    isDate?: boolean;
    /** How a value reads on the axis and in the tooltip; a plain number by default. */
    format?: (value: number) => string;
}

/**
 * One dot per row on two picked metrics. A numeric axis always reaches zero, so
 * the distance from the axis means what it looks like it means.
 */
export function metricsScatterChart<Row>(options: {
    data: Row[];
    x: Metric<Row>;
    y: Metric<Row>;
    name: (row: Row) => string;
    width: number;
    height: number;
}): HTMLElement {
    const { data, name, width, height } = options;
    const [xm, ym] = [axisOf(options.x), axisOf(options.y)];
    const rows = data.filter((d) => Number.isFinite(xm.value(d)) && Number.isFinite(ym.value(d)));
    if (rows.length === 0) return emptyChart('Nothing to place on these two axes.', 320);

    const chart = createChart({
        width,
        height,
        margin: { top: 28, right: 20, bottom: 48, left: 64 },
        label: `${ym.label} against ${xm.label}`,
    });

    const scaleFor = (axis: MetricAxis<Row>, range: [number, number]): Scale => {
        const [lo, hi] = d3.extent(rows, axis.value) as [number, number];
        if (axis.isDate) return d3.scaleTime().domain([lo, hi]).nice().range(range);
        return d3
            .scaleLinear()
            .domain([Math.min(0, lo), Math.max(0, hi)])
            .nice()
            .range(range);
    };
    const x = scaleFor(xm, [0, chart.innerWidth]);
    const y = scaleFor(ym, [chart.innerHeight, 0]);

    const xAxis = d3.axisBottom(x as d3.AxisScale<d3.AxisDomain>);
    if (!xm.isDate) xAxis.tickFormat((v) => xm.format(Number(v)));
    const yAxis = d3.axisLeft(y as d3.AxisScale<d3.AxisDomain>);
    if (!ym.isDate) yAxis.tickFormat((v) => ym.format(Number(v)));
    bottomAxis(chart, xAxis, { grid: true, label: xm.label });
    leftAxis(chart, yAxis, { grid: true, label: ym.label });

    // Zero lines on the numeric axes, a step stronger than the grid.
    if (!xm.isDate) {
        chart.plot
            .append('line')
            .attr('x1', x(0))
            .attr('x2', x(0))
            .attr('y2', chart.innerHeight)
            .attr('stroke', CHART.axis);
    }
    if (!ym.isDate) {
        chart.plot
            .append('line')
            .attr('y1', y(0))
            .attr('y2', y(0))
            .attr('x2', chart.innerWidth)
            .attr('stroke', CHART.axis);
    }

    const position = (d: Row): [number, number] => [x(xm.value(d)), y(ym.value(d))];
    chart.plot
        .append('g')
        .selectAll('circle')
        .data(rows)
        .join('circle')
        .attr('cx', (d) => position(d)[0])
        .attr('cy', (d) => position(d)[1])
        .attr('r', MARK.dotRadius)
        .attr('fill', peakVar('listening'))
        .attr('fill-opacity', 0.75)
        .attr('stroke', CHART.surface)
        .attr('stroke-width', 1);

    hoverNearest(
        chart,
        rows,
        position,
        () => MARK.dotRadius,
        (d) => ({
            title: name(d),
            lines: [
                `${xm.label}: ${xm.format(xm.value(d))}`,
                `${ym.label}: ${ym.format(ym.value(d))}`,
            ],
        })
    );

    return chart.root;
}

interface MetricAxis<Row> {
    value: (row: Row) => number;
    label: string;
    isDate: boolean;
    format: (value: number) => string;
}

function axisOf<Row>({ key, label, isDate = false, format }: Metric<Row>): MetricAxis<Row> {
    return {
        // A rate no play could answer is null, which `Number` would place at zero.
        value: (row) => (row[key] === null ? NaN : Number(row[key])),
        label,
        isDate,
        format: isDate
            ? (value) => new Date(value).toLocaleDateString()
            : (format ?? ((value) => value.toLocaleString())),
    };
}
