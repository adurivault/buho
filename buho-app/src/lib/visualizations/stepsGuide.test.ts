import { createScanner, rowsFromScan } from '#lib/data/sources/appleHealth/records.ts';
import { describe, expect, it } from 'vitest';
import type { DayPacket } from '#lib/data/queries/stepsGuideQueries.ts';
import {
    cadenceRows,
    counterListing,
    healthListing,
    healthRecord,
    speedRows,
    formatSpan,
    medianSteps,
    packetMarks,
    stepsPerMinute,
} from './stepsGuide';

describe('counterListing', () => {
    it('reads the counters as steps: two a cycle, the difference between writes', () => {
        const notes = counterListing().map((line) => line.note);
        expect(notes[0]).toBe(`Walking, since midnight: ${(620).toLocaleString()} steps`);
        expect(notes[2]).toContain(`${(184).toLocaleString()} steps more walking`);
        expect(notes[3]).toBe(`…and ${(4620).toLocaleString()} steps running`);
    });
});

describe('packetMarks', () => {
    const packet = (start: number, end: number, steps: number, runningSteps = 0): DayPacket => ({
        start,
        end,
        steps,
        runningSteps,
        activeSeconds: 0,
    });

    it('spans each window and stands it as tall as its steps a minute', () => {
        const marks = packetMarks([packet(420, 450, 4800, 4620), packet(450, 720, 200)]);
        expect(marks[0]).toMatchObject({ start: 420, end: 450, level: 1, faint: false });
        expect(marks[1].faint).toBe(true);
        expect(marks[1].level).toBeCloseTo(200 / 270 / 160);
        expect(marks[0].lines).toEqual([
            `${(4800).toLocaleString()} steps`,
            `${(160).toLocaleString()} a minute`,
            `${(4620).toLocaleString()} running`,
        ]);
    });

    it('never divides by a window of nothing', () => {
        expect(stepsPerMinute(packet(600, 600, 30))).toBe(30);
    });
});

describe('cadenceRows', () => {
    it('names every band in words, with how much of it was running', () => {
        const rows = cadenceRows([
            { band: 2, steps: 750, runningSteps: 0 },
            { band: 4, steps: 250, runningSteps: 250 },
        ]);
        expect(rows.map((row) => row.label)).toEqual([
            'under 60 a minute',
            '60 to 100 a minute',
            '100 to 140 a minute',
            '140 to 160 a minute',
            '160 to 180 a minute',
            '180 a minute and up',
        ]);
        expect(rows[2].share).toBe(0.75);
        expect(rows[4].detail).toBe(`${(100).toLocaleString()}% running`);
        expect(rows[2].detail).toBeNull();
    });
});

describe('days', () => {
    const days = (counts: number[]) =>
        counts.map((value, index) => ({
            date: `2024-03-${String(index + 1).padStart(2, '0')}`,
            value,
        }));

    it('finds the middle day', () => {
        expect(medianSteps(days([3, 1, 2]))).toBe(2);
        expect(medianSteps(days([4, 1, 3, 2]))).toBe(2.5);
        expect(medianSteps([])).toBeNull();
    });
});

describe('wording', () => {
    it('words a window', () => {
        expect(formatSpan(60)).toBe('1 minute');
        expect(formatSpan(900)).toBe(`${(15).toLocaleString()} minutes`);
        expect(formatSpan(7200)).toBe(`${(2).toLocaleString()} hours`);
    });
});

describe('healthListing', () => {
    it('is one line of the file, which the parser reads', () => {
        const scanner = createScanner();
        scanner.line(healthRecord);
        const { steps } = rowsFromScan(scanner.result(), 'Europe/Paris');
        // Written in the summer offset of the export, on a winter morning.
        expect(steps).toMatchObject([
            { startTimestamp: '2024-01-15 06:52:10', timestamp: '2024-01-15 07:01:44', steps: 812 },
        ]);
        expect(healthListing.map((line) => line.value).join(' ')).toBe(healthRecord);
    });
});

describe('speedRows', () => {
    it('sets each speed against the most common, and drops the stray ones', () => {
        const rows = speedRows([
            { from: 1, readings: 1 },
            { from: 4.5, readings: 100 },
            { from: 5, readings: 300 },
        ]);
        expect(rows.map((row) => [row.id, row.share])).toEqual([
            ['4.5', 100 / 300],
            ['5', 1],
        ]);
    });
});
