import { describe, it, expect } from 'vitest';
import { metricsScatterChart, type Metric } from './metricScatter';

interface Row {
    name: string;
    minutes: number;
    rate: number | null;
    day: number;
}

const ROWS: Row[] = [
    { name: 'A', minutes: 2000, rate: 1.9, day: Date.UTC(2024, 0, 2) },
    { name: 'B', minutes: 950, rate: 2.4, day: Date.UTC(2024, 3, 1) },
];
const MINUTES: Metric<Row> = { key: 'minutes', label: 'Listening time' };
const RATE: Metric<Row> = { key: 'rate', label: 'Skip rate' };
const DAY: Metric<Row> = { key: 'day', label: 'Day', isDate: true };

const draw = (x: Metric<Row>, y: Metric<Row>, data = ROWS) =>
    metricsScatterChart({ data, x, y, name: (row) => row.name, width: 1400, height: 760 });
const dots = (node: Element) => node.querySelectorAll('svg circle[fill-opacity]');
const zeroLines = (node: Element) =>
    node.querySelectorAll('svg > g > line[stroke="var(--chart-axis)"]');

describe('metricsScatterChart', () => {
    it('places one dot per row and names both axes', () => {
        const node = draw(MINUTES, RATE);
        expect(dots(node)).toHaveLength(2);
        expect(node.textContent).toContain('Listening time');
        expect(node.textContent).toContain('Skip rate');
        expect(zeroLines(node)).toHaveLength(2);
    });

    it('puts a date on a time axis, without a zero line', () => {
        expect(zeroLines(draw(DAY, RATE))).toHaveLength(1);
    });

    it('leaves out a row with no value, rather than placing it at zero', () => {
        expect(dots(draw(MINUTES, RATE, [ROWS[0], { ...ROWS[1], rate: null }]))).toHaveLength(1);
        const none = draw(MINUTES, RATE, [{ ...ROWS[0], rate: null }]);
        expect(none.classList.contains('chart-empty')).toBe(true);
    });
});
