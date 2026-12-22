import { afterEach, describe, expect, it } from 'vitest';
import {
    clock,
    dayMs,
    daysBetween,
    formatClock,
    formatDay,
    isoDay,
    localDate,
    localTimestamp,
    shiftDay,
    wallClock,
    wallClockDate,
    weekdayName,
} from './dates';

describe('days', () => {
    it('move across months, years and changes of clocks one at a time', () => {
        expect(shiftDay('2025-03-29', 1)).toBe('2025-03-30');
        expect(shiftDay('2025-03-30', 1)).toBe('2025-03-31');
        expect(shiftDay('2025-10-26', -1)).toBe('2025-10-25');
        expect(shiftDay('2024-12-31', 1)).toBe('2025-01-01');
        expect(shiftDay('2024-03-01', -1)).toBe('2024-02-29');
    });

    it('are counted with both ends', () => {
        expect(daysBetween('2024-02-28', '2024-03-01')).toBe(3);
        expect(daysBetween('2024-02-28', '2024-02-28')).toBe(1);
    });

    it('go to a UTC midnight and back', () => {
        expect(isoDay(dayMs('2024-02-29'))).toBe('2024-02-29');
        expect(dayMs('2024-02-29 18:42:00')).toBe(Date.UTC(2024, 1, 29));
    });
});

describe('an instant on the clock of the place', () => {
    it('keeps the digits, day included, on either side of UTC', () => {
        const instant = Date.UTC(2024, 0, 1, 23, 30, 5);
        expect(wallClock(instant, 60)).toBe('2024-01-02 00:30:05');
        expect(wallClockDate(instant, 60)).toBe('2024-01-02');
        expect(wallClock(instant, -300)).toBe('2024-01-01 18:30:05');
    });
});

describe('an instant on the browser’s clock', () => {
    const originalTz = process.env.TZ;
    afterEach(() => {
        process.env.TZ = originalTz;
    });

    it('takes the offset in force on that day', () => {
        process.env.TZ = 'Europe/Paris';
        expect(localTimestamp(new Date(Date.UTC(2024, 0, 15, 12)))).toBe('2024-01-15 13:00:00');
        expect(localTimestamp(new Date(Date.UTC(2024, 6, 15, 12)))).toBe('2024-07-15 14:00:00');
    });

    it('keeps the day of a local midnight, and pads every field', () => {
        process.env.TZ = 'Europe/Paris';
        expect(localDate(new Date(2024, 0, 15))).toBe('2024-01-15');
        expect(localTimestamp(new Date(2024, 0, 5, 3, 4, 5))).toBe('2024-01-05 03:04:05');
    });
});

describe('in words', () => {
    it('reads a minute of the day as a clock, the end of the day as 24:00', () => {
        expect(clock(0)).toBe('00:00');
        expect(clock(484.5)).toBe('08:04');
        expect(clock(1440)).toBe('24:00');
    });

    it('gives back what is not a date', () => {
        expect(formatDay('someday')).toBe('someday');
        expect(formatClock('someday')).toBe('');
    });

    it('starts the week on a Monday', () => {
        const monday = new Date(2024, 0, 1, 12);
        expect(weekdayName(0)).toBe(monday.toLocaleDateString(undefined, { weekday: 'short' }));
    });
});
