import { beforeEach, expect, it } from 'vitest';
import {
    completeTables,
    dropTable,
    insertRows,
    SLEEP_STRETCHES_TABLE,
} from '#lib/data/db/index.ts';
import { scalar, useHeadlessEngine } from '#lib/data/db/headless.testutil.ts';
import { SLEEP_STAGES, type SleepStage, type SleepStretch } from '#lib/types/sleep.ts';
import {
    getDaySleep,
    getNights,
    getSleepQuarters,
    getSleepSlots,
    getSleepSummary,
} from './sleepQueries';
import { getHealthMetrics } from './healthQueries';

useHeadlessEngine();

const stretch = (
    source: string,
    stage: SleepStage,
    from: string,
    to: string,
    night = from
): SleepStretch => ({
    source,
    timestamp: from,
    date: from.slice(0, 10),
    endTimestamp: to,
    stage,
    night,
    sleptMinutes:
        stage === 'awake' || stage === 'in_bed' ? 0 : (Date.parse(to) - Date.parse(from)) / 60_000,
});

const BEDTIME = '2024-05-01 23:52:00';
const STAGED = [
    stretch('apple-health', 'light', BEDTIME, '2024-05-02 00:07:00'),
    stretch('apple-health', 'deep', '2024-05-02 00:07:00', '2024-05-02 00:20:00', BEDTIME),
];

beforeEach(() => dropTable('sleep_stretches'));

it('draws a night across midnight, each slot in the stage it opens in', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, STAGED);

    const slots = await getSleepSlots();
    const day = Date.UTC(2024, 4, 1);
    expect(
        slots
            .sort((a, b) => a.x - b.x || a.slot - b.slot)
            .map(({ x, slot, value }) => [(x - day) / 86_400_000, slot, SLEEP_STAGES[value].id])
    ).toEqual([
        [0, 287, 'light'],
        [1, 0, 'light'],
        [1, 1, 'light'],
        [1, 2, 'deep'],
        [1, 3, 'deep'],
    ]);
});

it('counts a night once, however many recorded it, and brings the other back', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, [
        ...STAGED,
        stretch('garmin', 'asleep', '2024-05-01 23:50:00', '2024-05-02 07:00:00'),
        stretch('garmin', 'asleep', '2024-05-02 23:50:00', '2024-05-03 07:00:00'),
    ]);

    // The night with its stages, and the one only the watch has.
    expect(await getSleepSummary()).toEqual({
        nights: 2,
        firstDay: '2024-05-01',
        lastDay: '2024-05-03',
        medianSlept: (28 + 430) / 2,
        stages: [0, 1, 3],
    });

    await insertRows(SLEEP_STRETCHES_TABLE, STAGED);
    expect(await scalar('SELECT COUNT(*) FROM sleep')).toBe(3);
});

it('has no typical night when all there is is a bedtime', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, [
        stretch('apple-health', 'in_bed', BEDTIME, '2024-05-02 08:00:00'),
    ]);
    expect(await getSleepSummary()).toMatchObject({ nights: 1, medianSlept: null, stages: [5] });
});

it('reads an empty half of the module as empty, not missing', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, STAGED);
    await completeTables('health');
    expect(await getHealthMetrics()).toEqual([]);

    await dropTable('sleep_stretches');
    await completeTables('health');
    expect(await getSleepSummary()).toBeNull();
    expect(await getSleepSlots()).toEqual([]);
});

it('keeps a night whole on the day it ended', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, [
        ...STAGED,
        stretch('apple-health', 'asleep', '2024-05-02 14:00:00', '2024-05-02 14:20:00'),
    ]);

    const nights = [
        { date: '2024-05-02', start: -8, end: 20, slept: 28 },
        { date: '2024-05-02', start: 840, end: 860, slept: 20 },
    ];
    expect(await getNights()).toEqual(nights);
    expect(await getNights({ startDate: '2024-05-02', endDate: '2024-05-02' })).toEqual(nights);
    expect(await getNights({ startDate: '2024-05-01', endDate: '2024-05-01' })).toEqual([]);
});

it('gives each quarter-hour the stage it opens in, counted from one', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, STAGED);

    expect(await getSleepQuarters({ startDate: '2024-01-01', endDate: '2024-12-31' })).toEqual([
        { date: '2024-05-02', quarter: 0, value: 2 },
        { date: '2024-05-02', quarter: 1, value: 1 },
    ]);
});

it('cuts a day’s sleep at its midnights, and counts the night that ended in it', async () => {
    await insertRows(SLEEP_STRETCHES_TABLE, STAGED);

    expect(await getDaySleep('2024-05-01')).toEqual({
        stretches: [{ stage: 'light', start: 1432, end: 1440 }],
        slept: 0,
    });
    expect(await getDaySleep('2024-05-02')).toEqual({
        stretches: [
            { stage: 'light', start: 0, end: 7 },
            { stage: 'deep', start: 7, end: 20 },
        ],
        slept: 28,
    });
    expect(await getDaySleep('2024-05-09')).toEqual({ stretches: [], slept: 0 });

    await dropTable('sleep_stretches');
    await completeTables('health');
    expect(await getDaySleep('2024-05-01')).toBeNull();
});
