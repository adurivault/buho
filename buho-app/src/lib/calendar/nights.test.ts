import { describe, expect, it } from 'vitest';
import {
    meanSlept,
    nightHour,
    nightRange,
    nightShare,
    nightsUnderWay,
    sleptByDay,
    type Night,
} from './nights';

const night = (date: string, start: number, end: number, slept = end - start): Night => ({
    date,
    start,
    end,
    slept,
});

describe('nightRange', () => {
    it('runs over whole hours, from the first to fall asleep to the last to get up', () => {
        const nights = [night('2025-03-10', -45, 430), night('2025-03-11', 20, 560)];
        expect(nightRange(nights)).toEqual({ from: -60, to: 600 });
    });

    it('is ten hours at the least, however short the nights', () => {
        const { from, to } = nightRange([night('2025-03-10', 30, 330)]);
        expect(to - from).toBe(600);
        expect(from).toBeLessThanOrEqual(30);
        expect(to).toBeGreaterThanOrEqual(330);
    });

    it('leaves out the naps and the odd night', () => {
        const usual = Array.from({ length: 100 }, () => night('2025-03-10', -30, 420));
        const odd = [night('2025-05-01', 300, 840), night('2025-05-02', 850, 900)];
        expect(nightRange([...usual, ...odd])).toEqual(nightRange(usual));
    });

    it('has one without a night to go by', () => {
        expect(nightRange([])).toEqual({ from: -120, to: 600 });
    });
});

describe('nightShare', () => {
    it('places a minute between the two ends, and never past them', () => {
        const range = { from: -60, to: 540 };
        expect(nightShare(-60, range)).toBe(0);
        expect(nightShare(240, range)).toBe(0.5);
        expect(nightShare(900, range)).toBe(1);
        expect(nightShare(-300, range)).toBe(0);
    });
});

describe('nightHour', () => {
    it('reads the evening before as the clock did', () => {
        expect(nightHour(-60)).toBe(23);
        expect(nightHour(0)).toBe(0);
        expect(nightHour(470)).toBe(7);
    });
});

describe('nightsUnderWay', () => {
    it('counts the nights at each moment', () => {
        const nights = [night('2025-03-10', 0, 240), night('2025-03-11', 120, 360)];
        // An hour a step, read at its middle.
        expect(nightsUnderWay(nights, { from: 0, to: 480 }, 8)).toEqual([1, 1, 2, 2, 1, 1, 0, 0]);
    });
});

describe('sleptByDay', () => {
    it('adds a nap to its day and leaves out a night only known as time in bed', () => {
        const nights = [
            night('2025-03-10', -30, 420, 400),
            night('2025-03-10', 840, 870, 30),
            night('2025-03-11', -30, 420, 0),
        ];
        expect([...sleptByDay(nights)]).toEqual([['2025-03-10', 430]]);
        expect(meanSlept(nights)).toBe(430);
        expect(meanSlept([])).toBeNull();
    });
});
