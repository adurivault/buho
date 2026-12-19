import { describe, it, expect } from 'vitest';
import { WEEKDAY_NAMES, hourLabel, peakCell, weekHourChart } from './weekHour';

const options = {
    module: 'activity' as const,
    label: 'Entries by weekday and hour',
    legend: 'Entries',
    format: (value: number) => value.toLocaleString(),
    empty: 'Nothing here.',
};

const cells = [
    { dow: 1, hour: 9, value: 4 },
    { dow: 5, hour: 21, value: 12 },
    { dow: 0, hour: 23, value: 1 },
];

describe('weekHourChart', () => {
    it('draws every hour of every weekday, counted or not', () => {
        const node = weekHourChart(cells, options);
        expect(node.querySelectorAll('svg rect')).toHaveLength(7 * 24);
    });

    it('colours the counted cells from the module ramp, the rest as the grid', () => {
        const node = weekHourChart(cells, options);
        const fills = [...node.querySelectorAll('svg rect')].map((rect) =>
            rect.getAttribute('fill')
        );
        expect(fills.filter((fill) => fill?.includes('--accent-activity'))).toHaveLength(3);
        expect(fills.filter((fill) => fill === 'var(--chart-grid)')).toHaveLength(7 * 24 - 3);
    });

    it('names itself, and says so when there is nothing to draw', () => {
        expect(weekHourChart(cells, options).querySelector('svg')?.getAttribute('aria-label')).toBe(
            'Entries by weekday and hour'
        );
        const empty = weekHourChart([], options);
        expect(empty.classList.contains('chart-empty')).toBe(true);
        expect(empty).toHaveTextContent('Nothing here.');
    });
});

describe('peakCell', () => {
    it('finds the hour of the week counted the most', () => {
        const peak = peakCell(cells);
        expect(peak).toEqual({ dow: 5, hour: 21, value: 12 });
        expect(`${WEEKDAY_NAMES[peak!.dow]}s at ${hourLabel(peak!.hour)}`).toBe('Fridays at 21:00');
    });

    it('finds none when nothing was counted', () => {
        expect(peakCell([])).toBeNull();
        expect(peakCell([{ dow: 1, hour: 2, value: 0 }])).toBeNull();
    });
});
