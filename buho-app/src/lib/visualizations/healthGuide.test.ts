import { describe, expect, it } from 'vitest';
import type { DayReading } from '#lib/data/queries/healthGuideQueries.ts';
import {
    clock,
    dayCurves,
    dayExtremes,
    focusDay,
    formatEvery,
    EXAMPLE_RHYTHM,
    labelledReadings,
    monitoringListing,
    rhythmRows,
    rhythmStart,
    slotAverages,
} from './healthGuide';

const reading = (metric: string, minute: number, value: number): DayReading => ({
    metric,
    minute,
    value,
});

describe('monitoringListing', () => {
    it('shows the three signals, the negative score among them', () => {
        const text = monitoringListing.map((line) => line.value).join('\n');
        expect(text).toContain('heart_rate');
        expect(text).toMatch(/08:18 {2}stress_level_value {2}-2/);
        expect(text).toContain('respiration_rate');
    });

    it('prints a binary file without JSON punctuation, the values in one column', () => {
        const values = monitoringListing.map((line) => line.value);
        expect(values.join('')).not.toMatch(/[{}"]/);
        expect(new Set(values.map((line) => line.lastIndexOf(' ') + 1)).size).toBe(1);
    });
});

describe('dayCurves', () => {
    it('makes one curve per signal there is, in reading order', () => {
        const curves = dayCurves([
            reading('stress', 480, 20),
            reading('heart_rate', 480, 60),
            reading('heart_rate', 482, 64),
        ]);
        expect(curves.map((curve) => [curve.id, curve.points.length])).toEqual([
            ['heart_rate', 2],
            ['stress', 1],
        ]);
        expect(curves[0]).toMatchObject({ label: 'Heart rate', unit: 'bpm' });
    });
});

describe('dayExtremes', () => {
    it('finds the lowest and highest reading of a signal, with when', () => {
        expect(
            dayExtremes(
                [
                    reading('heart_rate', 60, 48),
                    reading('heart_rate', 1100, 140),
                    reading('stress', 0, 99),
                ],
                'heart_rate'
            )
        ).toEqual({ low: reading('heart_rate', 60, 48), high: reading('heart_rate', 1100, 140) });
        expect(dayExtremes([], 'heart_rate')).toBeNull();
    });
});

describe('wording', () => {
    it('words how often a signal was written', () => {
        expect(formatEvery(20)).toBe('every 20 seconds');
        expect(formatEvery(60)).toBe('every minute');
        expect(formatEvery(180)).toBe('every 3 minutes');
    });

    it('reads a minute of the day as a clock', () => {
        expect(clock(68)).toBe('01:08');
        expect(clock(1234)).toBe('20:34');
    });
});

describe('the rhythm of the readings', () => {
    const day = [
        // Overnight, heart rate alone.
        reading('heart_rate', 120, 50),
        reading('heart_rate', 122, 51),
        // From 9:00, all three.
        reading('heart_rate', 540, 70),
        reading('stress', 541, 30),
        reading('respiration', 543, 14),
        reading('heart_rate', 542, 72),
    ];

    it('opens on the half hour with every signal and the most readings', () => {
        expect(rhythmStart(day)).toBe(540);
        expect(rhythmStart([])).toBe(480);
        // Two windows hold all three; the fuller one wins.
        const fuller = [
            ...day,
            reading('heart_rate', 900, 60),
            reading('stress', 902, 20),
            reading('respiration', 904, 14),
            reading('stress', 905, 21),
            reading('respiration', 908, 15),
        ];
        expect(rhythmStart(fuller)).toBe(900);
    });

    it('falls back to the half hour with the most when none has them all', () => {
        expect(rhythmStart([reading('heart_rate', 120, 50), reading('stress', 900, 20)])).toBe(900);
    });

    it('keeps each signal’s readings inside the window', () => {
        const rows = rhythmRows(day, 540);
        expect(rows.map((row) => [row.id, row.readings])).toEqual([
            [
                'heart_rate',
                [
                    { minute: 540, value: 70 },
                    { minute: 542, value: 72 },
                ],
            ],
            ['respiration', [{ minute: 543, value: 14 }]],
            ['stress', [{ minute: 541, value: 30 }]],
        ]);
    });

    it('invents a half hour at two, three and four minutes', () => {
        const every = Object.fromEntries(
            EXAMPLE_RHYTHM.map((row) => [row.id, row.readings[1].minute - row.readings[0].minute])
        );
        expect(every).toEqual({ heart_rate: 2, respiration: 4, stress: 3 });
        // Half an hour of each, a value for every reading.
        for (const row of EXAMPLE_RHYTHM) {
            expect(row.readings.at(-1)!.minute).toBeLessThan(480 + 30);
            expect(row.readings.every((r) => Number.isFinite(r.value))).toBe(true);
        }
    });

    it('writes a value only where it has room from the last one written', () => {
        expect([...labelledReadings([0, 30, 60, 90], 24)]).toEqual([0, 1, 2, 3]);
        expect([...labelledReadings([0, 13, 26, 39, 52], 24)]).toEqual([0, 2, 4]);
        expect([...labelledReadings([], 24)]).toEqual([]);
    });
});

describe('slotAverages', () => {
    it('averages one signal per five minutes, the others left out', () => {
        expect(
            slotAverages(
                [
                    reading('heart_rate', 600, 60),
                    reading('heart_rate', 602, 64),
                    reading('stress', 601, 30),
                    reading('heart_rate', 611, 80),
                ],
                'heart_rate'
            )
        ).toEqual([
            { slot: 120, value: 62 },
            { slot: 122, value: 80 },
        ]);
    });
});

describe('focusDay', () => {
    it('opens on a full day, not the record', () => {
        const days = Array.from({ length: 11 }, (_, index) => ({
            date: `2024-03-${String(index + 1).padStart(2, '0')}`,
            readings: index === 10 ? 9_000 : 100 + index,
        }));
        expect(focusDay(days)).toBe('2024-03-10');
        expect(focusDay([])).toBeNull();
    });
});
