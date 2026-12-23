import * as d3 from 'd3';
import type { SeriesDay } from '#lib/data/queries/watchingGuideQueries.ts';
import { DAY_MS, dayMs, formatDay } from '#lib/utils/dates.ts';
import { formatDuration } from '#lib/utils/duration.ts';
import { plural } from '#lib/utils/format.ts';
import { truncate } from '#lib/utils/text.ts';
import type { SeriesSpan } from '#lib/visualizations/watchingGuide.ts';
import { CHART, bottomAxis, createChart, emptyChart, fillVar, peakVar } from './chart';

const LANE = 30;
/** Narrower than this and a day would not show. */
const MIN_BAR = 2;

/**
 * Time along the bottom, a lane per series: a line from its first day to its
 * last, and a bar for each day of it, as tall as the episodes watched that day.
 * One seen in a weekend is a block, one that waited a year for its next season
 * is two with a long line between.
 */
export function seriesSpansChart(
    spans: SeriesSpan[],
    options: { width?: number } = {}
): HTMLElement {
    if (spans.length === 0) return emptyChart('No series in this export.', 200);

    const { width = 860 } = options;
    // The share control sits over the top right corner.
    const margin = { top: 34, right: 12, bottom: 28, left: 176 };
    const chart = createChart({
        width,
        height: margin.top + margin.bottom + spans.length * LANE,
        margin,
        label: 'The days each series was watched on',
    });
    const first = d3.min(spans, ({ days }) => dayMs(days[0].date))!;
    const last = d3.max(spans, ({ days }) => dayMs(days.at(-1)!.date))! + DAY_MS;
    const x = d3.scaleUtc().domain([first, last]).range([0, chart.innerWidth]);
    const barWidth = Math.max(MIN_BAR, x(first + DAY_MS) - 1);
    const most = d3.max(spans, ({ days }) => d3.max(days, ({ episodes }) => episodes))!;
    const height = d3
        .scaleSqrt()
        .domain([0, most])
        .range([0, LANE - 8]);

    bottomAxis(chart, d3.axisBottom<Date>(x).ticks(Math.max(3, chart.innerWidth / 110)));

    spans.forEach((span, index) => {
        const row = chart.plot.append('g').attr('transform', `translate(0,${index * LANE})`);
        const foot = LANE - 4;
        row.append('rect')
            .attr('width', chart.innerWidth)
            .attr('y', foot)
            .attr('height', 1)
            .attr('fill', CHART.grid);
        row.append('text')
            .attr('x', -10)
            .attr('y', foot - 4)
            .attr('text-anchor', 'end')
            .attr('fill', 'currentColor')
            .text(truncate(span.show, 26))
            .append('title')
            .text(span.show);
        const from = x(dayMs(span.days[0].date));
        row.append('rect')
            .attr('x', from)
            .attr('y', foot - 0.5)
            .attr('width', Math.max(barWidth, x(dayMs(span.days.at(-1)!.date)) - from + barWidth))
            .attr('height', 2)
            .attr('fill', fillVar('watching'));
        row.append('g')
            .selectAll('rect')
            .data(span.days)
            .join('rect')
            .attr('x', (day) => x(dayMs(day.date)))
            .attr('y', (day) => foot - height(day.episodes))
            .attr('width', barWidth)
            .attr('height', (day) => height(day.episodes))
            .attr('fill', peakVar('watching'))
            .on('pointermove', (event: PointerEvent, day: SeriesDay) =>
                chart.tooltip.show(event, span.show, [
                    formatDay(day.date),
                    `${day.episodes.toLocaleString()} ${plural(day.episodes, 'episode')}, ${formatDuration(day.minutes)}`,
                ])
            )
            .on('pointerleave', () => chart.tooltip.hide());
    });

    return chart.root;
}
