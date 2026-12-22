import { describe, expect, it } from 'vitest';
import { DAY_MS, dayMs } from '#lib/utils/dates.ts';
import { highest, RollingTally, SINCE_START, type DayTallies } from './tally';

const FIRST = dayMs('2024-01-01');

/** Rows of `[day of the history, name, value]`, by day. */
const tallies = (rows: [number, number, number][]): DayTallies => ({
    day: rows.map(([day]) => FIRST / DAY_MS + day),
    name: rows.map(([, name]) => name),
    value: rows.map(([, , value]) => value),
    labels: ['Sam', 'Ada'],
});

const rows = tallies([
    [0, 0, 5],
    [1, 0, 2],
    [1, 1, 1],
    [9, 1, 4],
]);

describe('RollingTally', () => {
    it('holds each name’s total over the window, today included', () => {
        const tally = new RollingTally(rows, FIRST, 7, 10);
        tally.seek(1);
        expect([...tally.totals]).toEqual([7, 1]);
        expect([...tally.days]).toEqual([2, 1]);
        tally.seek(7);
        expect([...tally.totals]).toEqual([2, 1]);
        tally.seek(9);
        expect([...tally.totals]).toEqual([0, 4]);
    });

    it('goes back as well as forward', () => {
        const tally = new RollingTally(rows, FIRST, 7, 10);
        tally.seek(9);
        tally.seek(0);
        expect([...tally.totals]).toEqual([5, 0]);
    });

    it('keeps everything since the start', () => {
        const tally = new RollingTally(rows, FIRST, SINCE_START, 10);
        tally.seek(9);
        expect([...tally.totals]).toEqual([7, 5]);
    });

    it('knows the most each name will reach, whichever day is shown', () => {
        const tally = new RollingTally(rows, FIRST, 7, 10);
        expect([...tally.peaks]).toEqual([7, 4]);
        expect(tally.peak).toBe(7);
    });

    it('names what the day itself held', () => {
        const tally = new RollingTally(rows, FIRST, 7, 10);
        const today = (day: number) => {
            const held: [number, number][] = [];
            tally.seek(day);
            tally.today((name, value) => held.push([name, value]));
            return held.sort(([a], [b]) => a - b);
        };
        expect(today(1)).toEqual([
            [0, 2],
            [1, 1],
        ]);
        expect(today(5)).toEqual([]);
    });
});

describe('highest', () => {
    it('ranks the highest first and leaves out the zeros', () => {
        expect(highest([3, 0, 9, 5], 2)).toEqual([2, 3]);
        expect(highest([3, 0, 9, 5], 10)).toEqual([2, 3, 0]);
        expect(highest([], 3)).toEqual([]);
    });
});
