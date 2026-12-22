import { describe, expect, it } from 'vitest';
import { busiestDay, focusDay, longestGap } from './days';

const days = (...values: number[]) =>
    values.map((value, i) => ({ date: `2024-03-${String(i + 1).padStart(2, '0')}`, value }));

describe('focusDay', () => {
    it('opens a full day, but not the record', () => {
        expect(focusDay(days(1, 2, 3, 4, 5, 6, 7, 8, 9, 500))).toBe('2024-03-09');
    });

    it('leaves the empty days out while there are others', () => {
        expect(focusDay(days(0, 0, 0, 0, 0, 0, 3))).toBe('2024-03-07');
        expect(focusDay(days(0, 0))).toBe('2024-03-02');
        expect(focusDay([])).toBeNull();
    });
});

it('busiestDay takes the most, the first of them on a tie', () => {
    expect(busiestDay(days(1, 7, 7))?.date).toBe('2024-03-02');
    expect(busiestDay([])).toBeNull();
});

it('longestGap counts the days missing between two, and says after which', () => {
    const on = (...dates: string[]) => dates.map((date) => ({ date, value: 1 }));
    // Across the change to summer time and the end of a month.
    expect(longestGap(on('2024-03-01', '2024-03-03', '2024-03-30', '2024-04-02'))).toEqual({
        days: 26,
        after: '2024-03-03',
    });
    expect(longestGap(on('2024-03-01', '2024-03-02'))).toBeNull();
    expect(longestGap([])).toBeNull();
});
