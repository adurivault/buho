import { describe, expect, it } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop } from '../registry';
import { heartRateOf, markWorn, stampMs, stepsOf } from './minutes';
import { parseNights } from './sleep';

const utc = () => 0;

describe('the example export', () => {
    it('puts the pulse and the steps, written on UTC, on the clock of the account', async () => {
        const { health, steps, unrecognisedFiles } = await readDrop(fixtureEntries('fitbit'));

        expect(unrecognisedFiles).toBe(0);
        const pulse = health.filter(({ metric }) => metric === 'heart_rate');
        expect(pulse.map(({ timestamp, value }) => [timestamp, value])).toEqual([
            ['2024-03-01 08:10:00', 74],
            ['2024-03-01 08:11:00', 98],
            ['2024-03-02 00:30:00', 58],
        ]);
        expect(pulse[2].date).toBe('2024-03-02');
        expect(steps.map((packet) => [packet.startTimestamp, packet.steps, packet.worn])).toEqual([
            ['2024-03-01 08:11:00', 104, true],
            ['2024-03-01 08:12:00', 31, false],
        ]);
    });

    it('leaves the nights and their variability on the clock they are written on', async () => {
        const { health, sleep } = await readDrop(fixtureEntries('fitbit'));

        expect(
            health
                .filter(({ metric }) => metric === 'hrv_rmssd')
                .map(({ timestamp, value }) => [timestamp, value])
        ).toEqual([
            ['2024-03-02 00:10:00', 41.523],
            ['2024-03-02 00:15:00', 44.07],
        ]);
        expect(sleep.map(({ timestamp, stage }) => [timestamp.slice(11), stage])).toEqual([
            ['23:40:00', 'light'],
            // Two minutes awake the stages do not show.
            ['23:50:00', 'awake'],
            ['23:52:00', 'light'],
            ['00:10:00', 'deep'],
            ['00:30:00', 'awake'],
            ['00:40:00', 'rem'],
        ]);
        expect(new Set(sleep.map(({ night }) => night))).toEqual(new Set(['2024-03-01 23:40:00']));
        // What Fitbit itself counts.
        expect(sleep.reduce((sum, { sleptMinutes }) => sum + sleptMinutes, 0)).toBe(68);
    });
});

it('reads the month first', () => {
    expect(stampMs('03/01/24 07:12:05')).toBe(Date.UTC(2024, 2, 1, 7, 12, 5));
    expect(stampMs('2024-03-01T07:12:05')).toBeNaN();
    expect(stampMs(undefined)).toBeNaN();
});

it('skips a minute without a pulse or without a step', () => {
    expect(heartRateOf([{ dateTime: '03/01/24 07:12:05', value: { bpm: 0 } }, {}], utc)).toEqual(
        []
    );
    expect(stepsOf([{ dateTime: '03/01/24 07:12:00', value: '0' }, {}], utc)).toEqual([]);
    expect(stepsOf({}, utc)).toEqual([]);
});

it('cannot say whether a tracker without a sensor was worn', () => {
    const steps = stepsOf([{ dateTime: '03/01/24 07:12:00', value: '12' }], utc);
    expect(markWorn(steps, [])[0].worn).toBeNull();
});

describe('parseNights', () => {
    const night = { startTime: '2020-01-01T13:00:00.000', endTime: '2020-01-01T13:30:00.000' };

    it('reads a nap told in movements, the restless minutes as awake', () => {
        const levels = {
            data: [
                { dateTime: '2020-01-01T13:00:00.000', level: 'asleep', seconds: 1500 },
                { dateTime: '2020-01-01T13:25:00.000', level: 'restless', seconds: 300 },
            ],
        };
        expect(
            parseNights([{ ...night, levels }]).map(({ stage, sleptMinutes }) => [
                stage,
                sleptMinutes,
            ])
        ).toEqual([
            ['asleep', 25],
            ['awake', 0],
        ]);
    });

    it('keeps a night without a single level as one stretch', () => {
        expect(parseNights([{ ...night, minutesAsleep: 27 }])).toMatchObject([
            { stage: 'asleep', sleptMinutes: 27, endTimestamp: '2020-01-01 13:30:00' },
        ]);
        expect(parseNights([{ ...night, endTime: night.startTime }, null])).toEqual([]);
    });
});
