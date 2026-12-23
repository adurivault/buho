import { describe, expect, it } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop } from '../registry';
import type { ImportEntry } from '../types';
import { ouraParser } from './parser';
import { periodOf, readStamp, seriesOf, stretchesOf, type PeriodRow } from './periods';

const utc = () => 0;

const file = (name: string, content: string): ImportEntry => ({
    path: name,
    name,
    peek: async (length) => content.slice(0, length),
    text: async () => content,
    bytes: async () => new TextEncoder().encode(content),
});

describe('the example export', () => {
    it('reads the nights, one digit after the other, and leaves out a rest', async () => {
        const { sleep, unrecognisedFiles } = await readDrop(fixtureEntries('oura'));

        expect(unrecognisedFiles).toBe(0);
        expect(
            sleep.map(({ timestamp, stage, sleptMinutes }) => [timestamp, stage, sleptMinutes])
        ).toEqual([
            ['2024-03-01 23:50:00', 'awake', 0],
            ['2024-03-01 23:55:00', 'light', 10],
            ['2024-03-02 00:05:00', 'deep', 15],
            ['2024-03-02 00:20:00', 'rem', 5],
            ['2024-03-02 00:25:00', 'awake', 0],
            // A row written without its first two cells.
            ['2024-03-02 15:00:00', 'light', 20],
        ]);
    });

    it('puts the heart rate, on UTC, at the offset of the night nearest to it', async () => {
        const { health } = await readDrop(fixtureEntries('oura'));

        expect(health.map(({ timestamp, metric, value }) => [timestamp, metric, value])).toEqual([
            ['2024-03-01 08:10:05', 'heart_rate', 64],
            ['2024-03-02 00:15:00', 'heart_rate', 52],
            ['2024-03-01 23:55:00', 'hrv_rmssd', 41],
            ['2024-03-02 00:00:00', 'hrv_rmssd', 46],
        ]);
    });

    it('takes the nights’ own heart rate where its file is missing', async () => {
        const nights = fixtureEntries('oura').filter(({ name }) => name === 'sleepmodel.csv');
        const { health = [] } = await ouraParser.parse(nights, {
            paths: [],
            hasPathSegment: () => false,
        });
        expect(
            health.filter(({ metric }) => metric === 'heart_rate').map(({ value }) => value)
        ).toEqual([54, 52]);
    });
});

it('reads a row that comes whole inside quotes', async () => {
    const { health } = await readDrop([
        file('heartrate.csv', 'timestamp;bpm;source\n"2024-03-01T07:10:05.000Z;64;""awake"""\n'),
    ]);
    expect(health.map(({ value }) => value)).toEqual([64]);
});

it('reads a time with its offset, or without one', () => {
    expect(readStamp('2024-03-01T23:40:00.000+01:00')).toEqual({
        ms: Date.UTC(2024, 2, 1, 22, 40),
        offset: 60,
    });
    expect(readStamp('2024-03-01T23:40:00-0330')?.offset).toBe(-210);
    expect(readStamp('2024-03-01T23:40:00Z')).toEqual({
        ms: Date.UTC(2024, 2, 1, 23, 40),
        offset: 0,
    });
    expect(readStamp('soon')).toBeNull();
});

describe('a night', () => {
    const row: PeriodRow = {
        type: 'long_sleep',
        bedtime_start: '2024-03-01T23:00:00Z',
        bedtime_end: '2024-03-01T23:10:00Z',
        total_sleep_duration: '480',
        sleep_phase_30_sec: '',
        sleep_phase_5_min: '',
        heart_rate: '',
        hrv: '',
    };

    it('is one stretch without its stages, and stops at its end with too many', () => {
        expect(stretchesOf(periodOf(row)!, utc)).toMatchObject([
            { stage: 'asleep', sleptMinutes: 8 },
        ]);
        expect(
            stretchesOf(periodOf({ ...row, sleep_phase_5_min: '1122' })!, utc).map((s) => s.stage)
        ).toEqual(['deep']);
    });

    it('is none when it was deleted, or ends before it began', () => {
        expect(periodOf({ ...row, type: 'deleted' })).toBeNull();
        expect(periodOf({ ...row, bedtime_end: row.bedtime_start })).toBeNull();
    });

    it('has no readings in a cell that is not a series', () => {
        expect(seriesOf('', 'hrv_rmssd', utc)).toEqual([]);
        expect(seriesOf('null', 'hrv_rmssd', utc)).toEqual([]);
        expect(seriesOf('{"items":[1]}', 'hrv_rmssd', utc)).toEqual([]);
    });
});
