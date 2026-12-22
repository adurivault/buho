import { describe, expect, it } from 'vitest';
import { dayInYear, dayOfYear, sameDayIn, stepDay, weekdayFromMonday, yearLabel } from './dates';

describe('sameDayIn', () => {
    it('keeps the month and day, the 29th of February falling back to the 28th', () => {
        expect(sameDayIn('2025-08-14', 2023)).toBe('2023-08-14');
        expect(sameDayIn('2024-02-29', 2025)).toBe('2025-02-28');
    });
});

describe('dayOfYear and weekdayFromMonday', () => {
    it('count from the 1st of January and from Monday', () => {
        expect(dayOfYear('2025-01-01')).toBe(0);
        expect(dayOfYear('2024-12-31')).toBe(365);
        expect(weekdayFromMonday('2024-01-01')).toBe(0); // a Monday
        expect(weekdayFromMonday('2025-03-30')).toBe(6); // a Sunday
    });
});

describe('dayInYear', () => {
    const span = { firstDay: '2024-03-10', lastDay: '2024-12-31' };

    it('opens the same date when the year recorded around it', () => {
        expect(dayInYear('2025-08-14', 2024, span)).toBe('2024-08-14');
    });

    it('falls back to the last recorded day outside what the year holds', () => {
        expect(dayInYear('2025-01-20', 2024, span)).toBe('2024-12-31');
        expect(dayInYear(null, 2024, span)).toBe('2024-12-31');
        expect(dayInYear('2025-01-20', 2022, { firstDay: null, lastDay: null })).toBeNull();
    });
});

describe('stepDay', () => {
    it('steps inside the span and stops at its ends', () => {
        expect(stepDay('2024-12-31', 1, '2024-03-10', '2025-11-02')).toBe('2025-01-01');
        expect(stepDay('2024-03-10', -1, '2024-03-10', '2025-11-02')).toBeNull();
        expect(stepDay('2025-11-02', 1, '2024-03-10', '2025-11-02')).toBeNull();
    });
});

it('shortens a year to its two digits', () => {
    expect(yearLabel(2025)).toBe('’25');
});
