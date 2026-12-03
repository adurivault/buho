import { describe, it, expect } from 'vitest';
import { listeningClockChart } from './listeningCharts';
import type { HourWeekdayCell } from '#lib/data/queries/temporalQueries.ts';

const clock: HourWeekdayCell[] = [
    { dow: 1, hour: 8, minutes: 40, plays: 12 },
    { dow: 1, hour: 18, minutes: 90, plays: 30 },
    { dow: 6, hour: 22, minutes: 10, plays: 3 },
];

describe('listeningClockChart', () => {
    it('draws every hour of every weekday, played or not', () => {
        const node = listeningClockChart(clock);
        expect(node.querySelectorAll('svg rect')).toHaveLength(7 * 24);
    });

    it('colours the played cells from the listening ramp, the rest as the grid', () => {
        const fills = [...listeningClockChart(clock).querySelectorAll('svg rect')].map((r) =>
            r.getAttribute('fill')
        );
        expect(fills.filter((f) => f?.includes('--accent-listening'))).toHaveLength(3);
        expect(fills.filter((f) => f === 'var(--chart-grid)')).toHaveLength(7 * 24 - 3);
    });

    it('shows a stepped legend above the chart', () => {
        const node = listeningClockChart(clock);
        expect(node.querySelectorAll('.chart-ramp-steps > span')).toHaveLength(6);
    });

    it('falls back to an empty state', () => {
        expect(listeningClockChart([]).classList.contains('chart-empty')).toBe(true);
    });
});
