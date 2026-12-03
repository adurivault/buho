import { describe, expect, it } from 'vitest';
import { yearStripsChart } from './yearStrips';

const options = { module: 'listening' as const, legend: 'Minutes / day', format: String };

describe('yearStripsChart', () => {
    it('gives every year a row, quiet ones included, and every day with listening a mark', () => {
        const node = yearStripsChart(
            [
                { date: '2021-03-01', value: 20 },
                { date: '2023-07-14', value: 60 },
                { date: '2023-07-15', value: 0 },
            ],
            options
        );
        for (const year of ['2021', '2022', '2023']) expect(node.textContent).toContain(year);
        // Two days with listening, in the ramp; the strips behind them are in the grid colour.
        const days = [...node.querySelectorAll('svg rect')].filter((rect) =>
            rect.getAttribute('fill')?.startsWith('color-mix')
        );
        expect(days).toHaveLength(2);
    });

    it('says so when no day has any listening', () => {
        const node = yearStripsChart([{ date: '2024-01-01', value: 0 }], options);
        expect(node.classList.contains('chart-empty')).toBe(true);
    });
});
