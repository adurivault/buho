import { describe, expect, it } from 'vitest';
import type { SleepStage } from '#lib/types/sleep.ts';
import { resolveNights, stageOf, type SleepRecord } from './sleep';

/** Hours on an invented evening; past 24 is the next morning. */
const at = (hours: number) => Date.UTC(2024, 4, 1) + hours * 3600_000;
const record = (writer: string, stage: SleepStage, from: number, to: number): SleepRecord => ({
    writer,
    stage,
    startMs: at(from),
    endMs: at(to),
});

const stages = (records: SleepRecord[]) =>
    resolveNights(records).map((night) => night.map(({ stage }) => stage));

describe('stageOf', () => {
    it('reads the names of every version of Health', () => {
        expect(stageOf('HKCategoryValueSleepAnalysisAsleepCore')).toBe('light');
        expect(stageOf('HKCategoryValueSleepAnalysisAsleep')).toBe('asleep');
        expect(stageOf('HKCategoryValueSleepAnalysisSomethingNew')).toBeNull();
    });
});

describe('resolveNights', () => {
    it('drops the envelopes a night’s stages are written with', () => {
        expect(
            stages([
                record('Watch', 'in_bed', 22, 31),
                record('Watch', 'asleep', 23, 31),
                record('Watch', 'light', 23, 25),
                record('Watch', 'deep', 25, 27),
                record('Watch', 'awake', 27, 27.2),
            ])
        ).toEqual([['light', 'deep', 'awake']]);
    });

    it('keeps the writer with stages over a longer night without', () => {
        expect(
            stages([record('Phone', 'in_bed', 21, 33), record('Watch', 'light', 23, 30)])
        ).toEqual([['light']]);
    });

    it('keeps the longest of two nights told as well as each other', () => {
        const [night] = resolveNights([
            record('A', 'asleep', 23, 28),
            record('B', 'asleep', 23, 31),
        ]);
        expect(night[0].endMs).toBe(at(31));
    });

    it('never sews two writers into one night', () => {
        expect(
            stages([
                record('A', 'light', 23, 27),
                record('B', 'light', 26, 28),
                record('B', 'rem', 28, 29),
            ])
        ).toHaveLength(1);
    });

    it('tells a nap from the night before it', () => {
        expect(
            stages([record('Watch', 'light', 23, 31), record('Watch', 'light', 38, 39)])
        ).toHaveLength(2);
    });

    it('keeps the night one writer has when the other has none', () => {
        expect(
            stages([record('Watch', 'light', 23, 31), record('Phone', 'in_bed', 47, 55)])
        ).toEqual([['light'], ['in_bed']]);
    });

    it('ignores a record that ends before it starts', () => {
        expect(resolveNights([record('Watch', 'light', 25, 25)])).toEqual([]);
    });
});
