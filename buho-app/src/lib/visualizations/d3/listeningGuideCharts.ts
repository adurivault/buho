import { percent } from '#lib/utils/format.ts';
import * as d3 from 'd3';
import {
    PLAY_LENGTH_BIN_MS,
    PLAY_LENGTH_LAST_BIN,
    type PlayLengthBin,
} from '#lib/data/queries/listeningGuideQueries.ts';
import {
    STREAM_THRESHOLD_MS,
    clockLength,
    type PresenceLane,
} from '#lib/visualizations/listeningGuide.ts';
import {
    CHART,
    MARK,
    bottomAxis,
    createChart,
    emptyChart,
    fillVar,
    formatTick,
    haloText,
    leftAxis,
    peakVar,
    verticalBar,
} from './chart';

/**
 * The charts only the listening guide draws: one field of the export at a
 * time, so each says what that field holds before the guide combines them.
 */

/** Ticks on the play-length axis, in bins: 30 s, every minute to five, then every other. */
const LENGTH_TICKS = [6, 12, 24, 36, 48, 60, 84, 108, PLAY_LENGTH_LAST_BIN];

function binLabel(bin: number): string {
    return bin >= PLAY_LENGTH_LAST_BIN
        ? `${clockLength(bin * PLAY_LENGTH_BIN_MS)}+`
        : clockLength(bin * PLAY_LENGTH_BIN_MS);
}

/**
 * Plays by how long they lasted, five seconds a bar. The bars under thirty
 * seconds take the strong colour: those are the plays Spotify itself would not
 * count as a stream.
 */
export function playLengthChart(
    bins: PlayLengthBin[],
    options: { width?: number } = {}
): HTMLElement {
    const total = d3.sum(bins, (bin) => bin.plays);
    if (total === 0) return emptyChart('No play in this export records how long it lasted.', 240);

    const { width = 860 } = options;
    const chart = createChart({
        width,
        height: 280,
        margin: { top: 30, right: 16, bottom: 40, left: 56 },
        label: 'Plays by how long they lasted, in five-second bars',
    });

    const byBin = new Map(bins.map((bin) => [bin.bin, bin]));
    const slots = d3.range(PLAY_LENGTH_LAST_BIN + 1);
    const x = d3
        .scaleLinear()
        .domain([0, PLAY_LENGTH_LAST_BIN + 1])
        .range([0, chart.innerWidth]);
    const y = d3
        .scaleLinear()
        .domain([0, d3.max(bins, (bin) => bin.plays) ?? 1])
        .nice()
        .range([chart.innerHeight, 0]);
    const barWidth = Math.max(1, x(1) - x(0) - 1);
    const shortBins = STREAM_THRESHOLD_MS / PLAY_LENGTH_BIN_MS;

    leftAxis(
        chart,
        d3
            .axisLeft(y)
            .ticks(4)
            .tickFormat((v) => formatTick(Number(v))),
        {
            grid: true,
            label: 'Plays',
        }
    );
    bottomAxis(
        chart,
        d3
            .axisBottom(x)
            .tickValues(LENGTH_TICKS)
            .tickFormat((v) => binLabel(Number(v))),
        { label: 'Length of the play' }
    );

    chart.plot
        .append('g')
        .selectAll('path')
        .data(slots.filter((slot) => (byBin.get(slot)?.plays ?? 0) > 0))
        .join('path')
        .attr('d', (slot) => verticalBar(x(slot), barWidth, y(0), y(byBin.get(slot)?.plays ?? 0)))
        .attr('fill', (slot) => (slot < shortBins ? peakVar('listening') : fillVar('listening')));

    // The one reference line: where a play starts to count.
    const threshold = x(shortBins);
    chart.plot
        .append('line')
        .attr('x1', threshold)
        .attr('x2', threshold)
        .attr('y1', -12)
        .attr('y2', chart.innerHeight)
        .attr('stroke', CHART.ink)
        .attr('stroke-width', 1)
        .attr('stroke-dasharray', MARK.referenceDash);
    haloText(
        chart.plot
            .append('text')
            .attr('x', threshold + 6)
            .attr('y', -16)
            .attr('dy', '0.32em')
            .text('30 seconds')
    );

    // Full-height hit areas, so a two-pixel bar is not a two-pixel target.
    chart.plot
        .append('g')
        .selectAll('rect')
        .data(slots)
        .join('rect')
        .attr('x', (slot) => x(slot))
        .attr('y', 0)
        .attr('width', x(1) - x(0))
        .attr('height', chart.innerHeight)
        .attr('fill', 'transparent')
        .on('pointermove', (event: PointerEvent, slot) => {
            const plays = byBin.get(slot)?.plays ?? 0;
            const range =
                slot >= PLAY_LENGTH_LAST_BIN
                    ? `${binLabel(slot)} and longer`
                    : `${binLabel(slot)} to ${binLabel(slot + 1)}`;
            chart.tooltip.show(event, range, [
                `${plays.toLocaleString()} play${plays === 1 ? '' : 's'}`,
                `${percent(plays / total)} of all plays`,
            ]);
        })
        .on('pointerleave', () => chart.tooltip.hide());

    return chart.root;
}

export interface LaneGroup {
    title: string;
    lanes: PresenceLane[];
}

const LANE_HEIGHT = 18;
const GROUP_HEADER = 30;

/**
 * Months along the bottom, one lane per device or country. A month's cell is
 * as strong as that lane's share of the month: a phone used for everything is
 * solid, a laptop used now and then is faint, a country visited for a week is a
 * single pale mark.
 */
export function presenceLanesChart(
    groups: LaneGroup[],
    months: string[],
    options: { width?: number } = {}
): HTMLElement {
    const shown = groups.filter((group) => group.lanes.length > 0);
    if (shown.length === 0 || months.length === 0) {
        return emptyChart('No device or country recorded in this export.', 200);
    }

    const { width = 860 } = options;
    const laneCount = d3.sum(shown, (group) => group.lanes.length);
    const margin = { top: 4, right: 12, bottom: 28, left: 128 };
    const chart = createChart({
        width,
        height: margin.top + margin.bottom + shown.length * GROUP_HEADER + laneCount * LANE_HEIGHT,
        margin,
        label: 'Plays by device and by country, month by month',
    });

    const x = d3.scaleBand<string>().domain(months).range([0, chart.innerWidth]);
    const cellWidth = Math.max(1, x.bandwidth() - (x.bandwidth() > 4 ? 1 : 0));
    const monthName = (month: string) =>
        new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });

    // Years along the bottom, at each January.
    const januaries = months.filter((month) => month.endsWith('-01'));
    const everyOther = januaries.length > 12;
    bottomAxis(
        chart,
        d3
            .axisBottom(x)
            .tickValues(
                (januaries.length ? januaries : [months[0]]).filter(
                    (_, index) => !everyOther || index % 2 === 0
                )
            )
            .tickFormat((month) => month.slice(0, 4))
    );

    let top = 0;
    for (const group of shown) {
        chart.plot
            .append('text')
            .attr('x', -margin.left)
            .attr('y', top + GROUP_HEADER - 10)
            .attr('fill', CHART.ink)
            .attr('font-weight', 600)
            .text(group.title);
        top += GROUP_HEADER;

        for (const lane of group.lanes) {
            const row = chart.plot.append('g').attr('transform', `translate(0,${top})`);
            row.append('rect')
                .attr('x', 0)
                .attr('y', LANE_HEIGHT / 2 - 0.5)
                .attr('width', chart.innerWidth)
                .attr('height', 1)
                .attr('fill', CHART.grid);
            row.append('text')
                .attr('x', -10)
                .attr('y', LANE_HEIGHT / 2)
                .attr('dy', '0.32em')
                .attr('text-anchor', 'end')
                .attr('fill', 'currentColor')
                .text(lane.label);
            row.append('g')
                .selectAll('rect')
                .data(lane.cells)
                .join('rect')
                .attr('x', (cell) => x(cell.month) ?? 0)
                .attr('y', 2)
                .attr('width', cellWidth)
                .attr('height', LANE_HEIGHT - 4)
                .attr('rx', Math.min(2, cellWidth / 2))
                .attr('fill', peakVar('listening'))
                .attr('fill-opacity', (cell) => 0.18 + 0.82 * cell.share)
                .on('pointermove', (event: PointerEvent, cell) =>
                    chart.tooltip.show(event, `${lane.label} · ${monthName(cell.month)}`, [
                        `${cell.plays.toLocaleString()} play${cell.plays === 1 ? '' : 's'}`,
                        `${percent(cell.share)} of that month`,
                    ])
                )
                .on('pointerleave', () => chart.tooltip.hide());
            top += LANE_HEIGHT;
        }
    }

    return chart.root;
}
