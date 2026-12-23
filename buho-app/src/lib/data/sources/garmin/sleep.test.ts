import { describe, expect, it } from 'vitest';
import type { DecodedFit } from '#lib/data/formats/fit/decode.ts';
import { hrvReadingsFromFiles } from './healthReadings';
import { offsetTimeline, parseSleepNights, SLEEP_FILE } from './sleep';

const FIT_EPOCH = 631065600;

/** A monitoring file read at an instant by a watch so many minutes from UTC. */
const file = (utc: string, offsetMinutes: number): DecodedFit =>
    ({
        monitoringInfoMesgs: [
            {
                timestamp: new Date(utc),
                localTimestamp: Date.parse(utc) / 1000 - FIT_EPOCH + offsetMinutes * 60,
            },
        ],
        hrvValueMesgs: [],
    }) as unknown as DecodedFit;

const NIGHT = {
    sleepStartTimestampGMT: '2024-05-01T21:40:00.0',
    sleepEndTimestampGMT: '2024-05-02T05:10:00.0',
    calendarDate: '2024-05-02',
    sleepWindowConfirmationType: 'ENHANCED_CONFIRMED_FINAL',
    deepSleepSeconds: 5400,
    lightSleepSeconds: 14400,
    remSleepSeconds: 6000,
    awakeSleepSeconds: 1200,
};

const paris = () => 120;

describe('parseSleepNights', () => {
    it('reads a night as one stretch, on the watch’s clock', () => {
        expect(parseSleepNights([NIGHT], paris)).toEqual([
            {
                source: 'garmin',
                timestamp: '2024-05-01 23:40:00',
                date: '2024-05-01',
                endTimestamp: '2024-05-02 07:10:00',
                stage: 'asleep',
                night: '2024-05-01 23:40:00',
                sleptMinutes: 430,
            },
        ]);
    });

    it('leaves out a night the watch did not see', () => {
        // Garmin still writes the hours its owner usually sleeps, with no stages.
        const guess = {
            sleepStartTimestampGMT: NIGHT.sleepStartTimestampGMT,
            sleepEndTimestampGMT: NIGHT.sleepEndTimestampGMT,
            sleepWindowConfirmationType: 'UNCONFIRMED',
        };
        expect(
            parseSleepNights([guess, {}, { ...NIGHT, sleepEndTimestampGMT: null }], paris)
        ).toEqual([]);
    });

    it('reads nothing from a file that is no list of nights', () => {
        expect(parseSleepNights({ nights: [NIGHT] }, paris)).toEqual([]);
    });
});

describe('offsetTimeline', () => {
    it('gives the offset of the nearest file', () => {
        const at = offsetTimeline(
            [file('2024-06-10T08:00:00Z', -300), file('2024-05-01T08:00:00Z', 120)],
            () => 0
        );
        expect(at(Date.parse('2024-04-01T00:00:00Z'))).toBe(120);
        expect(at(Date.parse('2024-05-02T00:00:00Z'))).toBe(120);
        expect(at(Date.parse('2024-06-09T00:00:00Z'))).toBe(-300);
        expect(at(Date.parse('2024-07-01T00:00:00Z'))).toBe(-300);
    });

    it('falls back when no file says', () => {
        expect(offsetTimeline([], () => 60)(0)).toBe(60);
    });
});

it('reads heart rate variability, and not a five minutes without a value', () => {
    const night = {
        ...file('2024-05-01T22:00:00Z', 120),
        hrvValueMesgs: [
            { timestamp: new Date('2024-05-01T22:05:00Z'), value: 52.3 },
            { timestamp: new Date('2024-05-01T22:10:00Z') },
        ],
    } as unknown as DecodedFit;

    expect(hrvReadingsFromFiles([night], paris)).toEqual([
        {
            source: 'garmin',
            timestamp: '2024-05-02 00:05:00',
            date: '2024-05-02',
            metric: 'hrv_rmssd',
            value: 52.3,
        },
    ]);
});

it('knows its files by name', () => {
    expect(SLEEP_FILE.test('2024-05-01_2024-08-09_1234_sleepData.json')).toBe(true);
    expect(SLEEP_FILE.test('UDSFile_2024-05-01_2024-08-09.json')).toBe(false);
});
