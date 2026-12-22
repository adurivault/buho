import { describe, expect, it } from 'vitest';
import { formatMonth, formatShortDay, isoDay, monthName } from '#lib/utils/dates.ts';
import type { Domain } from './constellation';
import { bucketFinder, bucketLabel, stripTicks, timeBuckets } from './timeBuckets';

const day = (date: string) => Date.parse(`${date}T00:00:00Z`);
const span = (from: string, to: string): Domain => [day(from), day(to)];

describe('timeBuckets', () => {
    it('takes the finest calendar unit that fits', () => {
        const unit = (to: string) => timeBuckets(span('2020-01-01', to), 40).unit;
        expect(unit('2020-01-31')).toBe('day');
        expect(unit('2020-09-01')).toBe('week');
        expect(unit('2023-01-01')).toBe('month');
        expect(unit('2028-01-01')).toBe('quarter');
        expect(unit('2038-01-01')).toBe('half');
        expect(unit('2055-01-01')).toBe('year');
    });

    it('covers the stretch with whole units', () => {
        const { edges } = timeBuckets(span('2019-06-11', '2020-02-03'), 10);
        expect(edges.map(isoDay)).toEqual([
            '2019-06-01',
            '2019-07-01',
            '2019-08-01',
            '2019-09-01',
            '2019-10-01',
            '2019-11-01',
            '2019-12-01',
            '2020-01-01',
            '2020-02-01',
            '2020-03-01',
        ]);
    });
});

describe('bucketFinder', () => {
    it('puts every day in its bucket, both ends included, and none outside', () => {
        const buckets = timeBuckets(span('2024-01-15', '2024-04-01'), 4);
        expect(buckets.unit).toBe('month');
        const find = bucketFinder(buckets);
        expect(['2024-01-01', '2024-01-31', '2024-02-29', '2024-03-31'].map(day).map(find)).toEqual(
            [0, 0, 1, 2]
        );
        expect(find(day('2023-12-31'))).toBe(-1);
        expect(find(day('2024-04-01'))).toBe(-1);
    });
});

describe('bucketLabel', () => {
    it('names each unit', () => {
        const label = (to: string, most: number) =>
            bucketLabel(timeBuckets(span('2024-01-01', to), most), 0);
        expect(label('2024-01-05', 10)).toBe(formatShortDay('2024-01-01'));
        expect(label('2024-02-20', 10)).toBe(`Week of ${formatShortDay('2024-01-01')}`);
        expect(label('2024-08-01', 10)).toBe(formatMonth('2024-01-01'));
        expect(label('2026-01-01', 10)).toBe(`${monthName(0)} – ${formatMonth('2024-03-01')}`);
        expect(label('2028-01-01', 10)).toBe(`${monthName(0)} – ${formatMonth('2024-06-01')}`);
        expect(label('2034-01-01', 10)).toBe('2024');
    });
});

describe('stripTicks', () => {
    const years = span('2019-06-11', '2026-12-20');
    const labels = (domain: Domain, width: number) =>
        stripTicks(domain, width).map(({ label }) => label);

    it('writes as many years as the strip has room for', () => {
        expect(labels(years, 160)).toEqual(['2020', '2022', '2024', '2026']);
        expect(labels(years, 105)).toEqual(['2020', '2025']);
        expect(labels(years, 0)).toEqual([]);
    });

    it('places them on the time axis', () => {
        // Four years over 400 pixels; 2020 and 2024 would stick out of the ends.
        const ticks = stripTicks(span('2020-01-01', '2024-01-01'), 400);
        expect(ticks.map(({ label }) => label)).toEqual(['2021', '2022', '2023']);
        expect(ticks[1].left).toBeCloseTo(200, 0);
    });

    it('writes months, then days, on a shorter stretch', () => {
        expect(labels(span('2024-02-10', '2024-06-20'), 160)).toContain(formatMonth('2024-04-01'));
        expect(labels(span('2024-02-10', '2024-02-20'), 160).length).toBeGreaterThan(0);
    });
});
