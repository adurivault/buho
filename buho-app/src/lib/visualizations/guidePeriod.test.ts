import { describe, expect, it } from 'vitest';
import {
    binsToRange,
    daysWithin,
    periodBins,
    periodTicks,
    periodUnit,
    rangeToBins,
} from './guidePeriod';

const day = (date: string, value = 1) => ({ date, value });

describe('periodBins', () => {
    it('has no bar without a day', () => {
        expect(periodBins([])).toEqual([]);
    });

    it('draws a short export day by day, the empty days included', () => {
        expect(periodBins([day('2024-02-28', 3), day('2024-03-01', 5)])).toEqual([
            { start: '2024-02-28', end: '2024-02-28', value: 3 },
            { start: '2024-02-29', end: '2024-02-29', value: 0 },
            { start: '2024-03-01', end: '2024-03-01', value: 5 },
        ]);
    });

    it('cuts weeks on Mondays, the outer ones to the export', () => {
        // 2024-01-03 is a Wednesday.
        const bins = periodBins([day('2024-01-03'), day('2024-01-08', 2), day('2024-06-04')]);
        expect(bins[0]).toEqual({ start: '2024-01-03', end: '2024-01-07', value: 1 });
        expect(bins[1]).toEqual({ start: '2024-01-08', end: '2024-01-14', value: 2 });
        expect(bins.at(-1)).toEqual({ start: '2024-06-03', end: '2024-06-04', value: 1 });
    });

    it('goes by calendar month over years, and loses no day', () => {
        const bins = periodBins([day('2020-01-15', 4), day('2021-02-28', 6), day('2023-12-02', 1)]);
        expect(periodUnit('2020-01-15', '2023-12-02')).toBe('month');
        expect(bins).toHaveLength(48);
        expect(bins[0]).toEqual({ start: '2020-01-15', end: '2020-01-31', value: 4 });
        expect(bins[13]).toEqual({ start: '2021-02-01', end: '2021-02-28', value: 6 });
        expect(bins.at(-1)).toEqual({ start: '2023-12-01', end: '2023-12-02', value: 1 });
    });
});

describe('ranges', () => {
    const bins = periodBins([day('2024-03-01'), day('2024-03-05')]);

    it('is no window at all when every bar is in it', () => {
        expect(binsToRange(bins, 0, 4)).toBeUndefined();
        expect(rangeToBins(bins, undefined)).toEqual([0, 4]);
    });

    it('goes from bars to dates and back', () => {
        const range = binsToRange(bins, 1, 3)!;
        expect(range).toEqual({ startDate: '2024-03-02', endDate: '2024-03-04' });
        expect(rangeToBins(bins, range)).toEqual([1, 3]);
    });

    it('keeps the days in the range, both ends counted', () => {
        const days = [day('2024-03-01'), day('2024-03-02'), day('2024-03-04'), day('2024-03-05')];
        const range = { startDate: '2024-03-02', endDate: '2024-03-04' };
        expect(daysWithin(days, range, (one) => one.date)).toEqual([days[1], days[2]]);
        expect(daysWithin(days, undefined, (one) => one.date)).toBe(days);
    });
});

describe('periodTicks', () => {
    it('marks where each year begins', () => {
        const bins = periodBins([day('2020-11-15'), day('2023-02-02')]);
        expect(periodTicks(bins)).toEqual([
            { bin: 2, label: '2021' },
            { bin: 14, label: '2022' },
            { bin: 26, label: '2023' },
        ]);
    });

    it('thins the labels out over a long export', () => {
        const bins = periodBins([day('2000-01-01'), day('2024-01-01')]);
        expect(periodTicks(bins).length).toBeLessThanOrEqual(8);
    });
});
