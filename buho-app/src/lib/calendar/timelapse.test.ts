import { describe, expect, it } from 'vitest';
import { DAY_MS, dayMs, formatMonth } from '#lib/utils/dates.ts';
import { CALENDAR_ORDER } from './figures';
import { SINCE_START } from './tally';
import {
    buildTimelapse,
    dayAt,
    figureAt,
    figureBetween,
    firstDay,
    heightOf,
    INDICATORS,
    indicatorName,
    indicatorText,
    outsideNote,
    rollingAmounts,
    rollingNames,
    windowStart,
    yearTicks,
    type IndicatorId,
    type TimelapseData,
    type TimelapseRows,
} from './timelapse';

const n = (value: number) => value.toLocaleString();

/** Each name on each of its days, as the query returns them: by day. */
function names(entries: [string, number][]) {
    const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return {
        day: sorted.map(([day]) => dayMs(day) / DAY_MS),
        name: sorted.map(([, name]) => name),
        value: sorted.map(() => 1),
        labels: ['Sam', 'Ada', 'Noor'],
    };
}

const seriesOf = (data: TimelapseData | null, id: IndicatorId) =>
    data!.series.find((s) => s.id === id)!;

describe('INDICATORS', () => {
    it('lists the modules in the calendar’s order, every one of them', () => {
        expect([...new Set(INDICATORS.map((i) => i.module))]).toEqual(CALENDAR_ORDER);
    });
});

describe('rollingAmounts', () => {
    const days = [1, 2, null, 4, 5, 6, 7, 8, 9];

    it('adds up the days of the window, today included', () => {
        expect(rollingAmounts(days, 7, 'sum')).toEqual([1, 3, 3, 7, 12, 18, 25, 32, 39]);
    });

    it('averages over the days that were recorded, once there are enough', () => {
        expect(rollingAmounts([10, null, 20, 30, 40, 50], 7, 'mean')).toEqual([
            null,
            null,
            null,
            null,
            25,
            30,
        ]);
    });

    it('has no figure for a window without a recorded day', () => {
        const gap = [3, ...new Array<null>(8).fill(null), 5];
        expect(rollingAmounts(gap, 7, 'sum')).toEqual([3, 3, 3, 3, 3, 3, 3, null, null, 5]);
    });

    it('keeps everything since the start', () => {
        expect(rollingAmounts(days, SINCE_START, 'sum').at(-1)).toBe(42);
    });
});

describe('rollingNames', () => {
    const first = dayMs('2024-01-01');
    const chats = names([
        ['2024-01-01', 0],
        ['2024-01-02', 0],
        ['2024-01-02', 1],
        ['2024-01-10', 2],
    ]);

    it('counts a name once however many days hold it, and lets it go with its last one', () => {
        // The 8th still holds the 2nd's two names; the 9th no longer does.
        expect(rollingNames(chats, first, 10, 7)).toEqual([1, 2, 2, 2, 2, 2, 2, 2, null, 1]);
    });

    it('counts every name met since the start', () => {
        expect(rollingNames(chats, first, 10, SINCE_START).at(-1)).toBe(3);
    });
});

describe('buildTimelapse', () => {
    const rows: TimelapseRows = {
        coverage: {
            messages: { first: '2024-01-01', last: '2024-01-20' },
            positions: { first: '2024-01-05', last: '2024-01-31' },
        },
        amounts: {
            km: [
                { date: '2024-01-05', value: 10 },
                { date: '2024-01-06', value: 90 },
                { date: '2024-01-31', value: 5 },
            ],
            messages: [
                { date: '2024-01-01', value: 4 },
                { date: '2024-01-20', value: 6 },
            ],
        },
        tallies: {
            conversations: names([
                ['2024-01-01', 0],
                ['2024-01-20', 1],
            ]),
        },
        hours: {},
    };

    it('runs from the first day of any module to the last', () => {
        const data = buildTimelapse(rows, 7)!;
        expect(data.first).toBe('2024-01-01');
        expect(data.count).toBe(31);
        expect(dayAt(data, 30)).toBe('2024-01-31');
        expect(data.series.map((s) => s.id)).toEqual(['km', 'conversations', 'messages']);
    });

    it('reads a log’s silence as zero and a recorder’s as unknown', () => {
        const data = buildTimelapse(rows, 7);
        expect(seriesOf(data, 'messages').values[10]).toBe(0);
        expect(seriesOf(data, 'conversations').values[10]).toBe(0);
        expect(seriesOf(data, 'km').values[15]).toBeNull();
    });

    it('says nothing outside a module’s days, however wide the window', () => {
        const data = buildTimelapse(rows, 30);
        expect(seriesOf(data, 'km').values[3]).toBeNull();
        expect(seriesOf(data, 'messages').values[19]).toBe(10);
        // The window still holds the 20th, but the export has ended.
        expect(seriesOf(data, 'messages').values[20]).toBeNull();
    });

    it('keeps a total counted since the start once its export has ended', () => {
        const data = buildTimelapse(rows, SINCE_START);
        const messages = seriesOf(data, 'messages');
        expect(figureAt(messages, 30, SINCE_START)).toBe(10);
        expect(figureAt(seriesOf(data, 'km'), 3, SINCE_START)).toBeNull();
        expect(figureAt(seriesOf(buildTimelapse(rows, 7), 'messages'), 30, 7)).toBeNull();
    });

    it('ticks a total over between two days', () => {
        const messages = seriesOf(buildTimelapse(rows, SINCE_START), 'messages');
        expect(figureBetween(messages, 18)).toBe(4);
        expect(figureBetween(messages, 18.5)).toBe(7);
        expect(figureBetween(messages, 25.5)).toBe(10);
    });

    it('knows the first day before anything is counted', () => {
        expect(firstDay(rows)).toBe('2024-01-01');
        expect(firstDay({ coverage: {} })).toBeNull();
    });

    it('leaves out an indicator with nothing to show, and is nothing without a day', () => {
        const empty = { ...rows, tallies: { conversations: names([]) } };
        expect(buildTimelapse(empty, 7)!.series.map((s) => s.id)).toEqual(['km', 'messages']);
        expect(buildTimelapse({ coverage: {}, amounts: {}, tallies: {}, hours: {} }, 7)).toBeNull();
    });

    it('counts from the history’s first day at the earliest', () => {
        const data = buildTimelapse(rows, 7)!;
        expect(windowStart(data, 2)).toBe('2024-01-01');
        expect(windowStart(data, 10)).toBe('2024-01-05');
        expect(windowStart(buildTimelapse(rows, SINCE_START)!, 10)).toBe('2024-01-01');
    });
});

describe('heightOf', () => {
    const base = {
        id: 'km',
        module: 'positions',
        kind: 'sum',
        values: [],
        low: 0,
        top: 100,
    } as const;

    it('stands the highest figure at the top of the lane', () => {
        expect(heightOf({ ...base, values: [], scale: 'linear' }, 25, 30)).toBe(0.25);
        expect(heightOf({ ...base, values: [], scale: 'sqrt' }, 25, 30)).toBe(0.5);
        // A running total is drawn as it climbs.
        expect(heightOf({ ...base, values: [], scale: 'sqrt' }, 25, SINCE_START)).toBe(0.25);
    });

    it('runs a rate from its lowest to its highest, the lowest still showing', () => {
        const rate = { ...base, values: [], scale: 'range', low: 50, top: 60 } as const;
        expect(heightOf({ ...rate, values: [] }, 60, 30)).toBe(1);
        expect(heightOf({ ...rate, values: [] }, 50, 30)).toBeGreaterThan(0);
        expect(heightOf({ ...rate, values: [], low: 60 }, 60, 30)).toBeGreaterThan(0);
    });
});

describe('yearTicks', () => {
    it('marks each new year the history crosses', () => {
        const ticks = yearTicks({ first: '2023-12-22', count: 20 });
        expect(ticks).toEqual([{ year: 2024, share: 0.5 }]);
        expect(yearTicks({ first: '2024-01-01', count: 5 })).toEqual([{ year: 2024, share: 0 }]);
        expect(yearTicks({ first: '2024-02-01', count: 5 })).toEqual([]);
    });
});

describe('in words', () => {
    const over = { measure: 'minutes', window: 30 } as const;

    it('prints a figure in its unit, a dash for an unknown one', () => {
        expect(indicatorText('km', 1234.4, 'minutes')).toBe(`${n(1234)} km`);
        expect(indicatorText('listened', 1500, 'minutes')).toBe(`${n(25)} h`);
        expect(indicatorText('listened', 1500, 'plays')).toBe(n(1500));
        expect(indicatorText('restingRate', 54.6, 'minutes')).toBe(`${n(55)} bpm`);
        expect(indicatorText('messages', null, 'minutes')).toBe('—');
    });

    it('names what is counted, in the number it is', () => {
        expect(indicatorName('conversations', 1, over)).toBe('active conversation');
        expect(indicatorName('conversations', 12, over)).toBe('active conversations');
        expect(indicatorName('conversations', 12, { ...over, window: SINCE_START })).toBe(
            'conversations'
        );
        expect(indicatorName('listened', 3, { ...over, measure: 'plays' })).toBe('plays');
        expect(indicatorName('cities', 1, over)).toBe('city stayed in');
    });

    it('says when a module’s days start or end, on a day outside them', () => {
        const span = { first: '2024-01-05', last: '2024-01-20' };
        expect(outsideNote(span, '2024-01-01')).toBe(`Starts ${formatMonth('2024-01-05')}`);
        expect(outsideNote(span, '2024-01-31')).toBe(`Ends ${formatMonth('2024-01-20')}`);
        expect(outsideNote(span, '2024-01-10')).toBeNull();
    });
});
