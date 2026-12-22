// The Google activity guide's queries against the real DuckDB engine.
//
// The entries go in through the parser and the table's own staging spec, so
// what the guide counts is what an import stores: an ad among the videos, the
// same video watched twice, one search typed in two cases, a followed result
// wrapped in Google's redirect, a Chrome visit that no search led to. Times sit around midday UTC so the stored
// local dates do not move with the time zone the suite runs in.
import { describe, it, expect, beforeAll } from 'vitest';
import { useHeadlessEngine } from '../db/headless.testutil';
import { GOOGLE_ACTIVITY_TABLE, insertRows } from '../db';
import { parseActivityEntry } from '../sources/googleActivity/parser';
import type { RawMyActivityEntry } from '#lib/types/googleActivity.ts';
import {
    getActivityDays,
    getActivityPoints,
    getActivitySummary,
    getDayEntries,
    getLocationSources,
    getOldestEntry,
    getPlacedSpots,
    getSearchDays,
    getSearchNames,
    getWeekHours,
    getYouTubeNames,
} from './activityGuideQueries';

useHeadlessEngine();

const watched = (title: string, id: string, channel: string, time: string, ad = false) => ({
    header: 'YouTube',
    title: `Watched ${title}`,
    titleUrl: `https://www.youtube.com/watch?v=${id}`,
    subtitles: [{ name: channel, url: 'https://www.youtube.com/channel/example' }],
    time,
    products: ['YouTube'],
    ...(ad ? { details: [{ name: 'From Google Ads' }] } : {}),
});

const ENTRIES: RawMyActivityEntry[] = [
    watched('How Tides Work', 'tide0001', 'Ocean Notes', '2024-03-01T11:00:00.000Z'),
    watched('Knots', 'knot0001', 'Rope Hours', '2024-03-01T11:30:00.000Z'),
    watched('Big Sale', 'sale0001', 'Shop', '2024-03-01T11:45:00.000Z', true),
    watched('How Tides Work', 'tide0001', 'Ocean Notes', '2024-03-02T11:00:00.000Z'),
    {
        header: 'Search',
        title: 'Searched for bike repair',
        titleUrl: 'https://www.google.com/search?q=bike+repair',
        time: '2024-03-01T12:00:00.000Z',
        products: ['Search'],
    },
    {
        header: 'Search',
        title: 'Searched for Bike Repair',
        titleUrl: 'https://www.google.com/search?q=Bike+Repair',
        time: '2024-03-02T12:00:00.000Z',
        products: ['Search'],
        locationInfos: [
            {
                name: 'At this general area',
                url: 'https://www.google.com/maps/@?api=1&map_action=map&center=45.000000,5.000000&zoom=12',
                source: 'From your device',
            },
        ],
    },
    {
        header: 'Search',
        title: 'Visited Fix your chain',
        titleUrl: 'https://www.google.com/url?q=https://www.example.org/chain',
        time: '2024-03-02T12:10:00.000Z',
        products: ['Search'],
    },
    {
        header: 'Maps',
        title: 'Directions to Station',
        titleUrl: 'https://www.google.com/maps/dir/Station',
        time: '2024-03-02T12:30:00.000Z',
        products: ['Maps'],
    },
    {
        header: 'Chrome',
        title: 'Visited Chain sizes',
        titleUrl: 'https://www.example.net/chains',
        time: '2024-03-02T12:40:00.000Z',
        products: ['Chrome'],
    },
];

beforeAll(() =>
    insertRows(
        GOOGLE_ACTIVITY_TABLE,
        ENTRIES.map(parseActivityEntry).filter((row) => row !== null)
    )
);

describe('getActivitySummary', () => {
    it('counts the entries, the days and the services', async () => {
        const summary = await getActivitySummary();
        expect(summary).toMatchObject({
            entries: 9,
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
            located: 1,
            ads: 1,
        });
        expect(summary.services).toEqual([
            { service: 'youtube', entries: 4 },
            { service: 'search', entries: 3 },
            { service: 'chrome', entries: 1 },
            { service: 'maps', entries: 1 },
        ]);
    });
});

describe('getActivityDays', () => {
    it('counts the entries of each day', async () => {
        expect(await getActivityDays()).toEqual([
            { date: '2024-03-01', value: 4 },
            { date: '2024-03-02', value: 5 },
        ]);
    });
});

describe('getDayEntries', () => {
    it("lists a day's entries in order, the ad marked", async () => {
        const day = await getDayEntries('2024-03-01');
        expect(day.map((entry) => `${entry.service} ${entry.action} ${entry.label}`)).toEqual([
            'youtube watched How Tides Work',
            'youtube watched Knots',
            'youtube watched Big Sale',
            'search searched bike repair',
        ]);
        expect(day[0].secondary).toBe('Ocean Notes');
        expect(day.map((entry) => entry.isAd)).toEqual([false, false, true, false]);
    });
});

describe('getActivityPoints', () => {
    it('places every entry on its day', async () => {
        const points = await getActivityPoints();
        expect(points).toHaveLength(9);
        expect(points[0]).toMatchObject({
            x: Date.UTC(2024, 2, 1),
            matched: true,
            service: 'youtube',
            action: 'watched',
            label: 'How Tides Work',
        });
    });
});

describe('getYouTubeNames', () => {
    it('ranks the channels and finds the video watched twice, ads counted apart', async () => {
        expect(await getYouTubeNames()).toEqual({
            channels: [
                { name: 'Ocean Notes', entries: 2 },
                { name: 'Rope Hours', entries: 1 },
            ],
            replays: [{ name: 'How Tides Work', entries: 2 }],
            watched: 3,
            videos: 2,
            replayed: 1,
            ads: 1,
        });
    });
});

describe('getSearchNames', () => {
    it('counts a search typed in two cases once, and only the sites a result led to', async () => {
        expect(await getSearchNames()).toEqual({
            searches: [{ name: 'Bike Repair', entries: 2 }],
            sites: [{ name: 'example.org', entries: 1 }],
            made: 2,
            distinct: 1,
            siteCount: 1,
        });
    });
});

describe('locations', () => {
    it('says where Google placed you, and how it knew', async () => {
        expect(await getLocationSources()).toEqual([{ name: 'From your device', entries: 1 }]);
        expect(await getPlacedSpots()).toEqual([{ lat: 45, lon: 5, entries: 1 }]);
    });
});

describe('getWeekHours', () => {
    const total = (cells: { value: number }[]) => cells.reduce((sum, cell) => sum + cell.value, 0);

    it('counts every entry once, by weekday and hour', async () => {
        expect(total(await getWeekHours())).toBe(9);
    });

    it('keeps to one service when asked, on the weekdays it was used', async () => {
        const cells = await getWeekHours('youtube');
        expect(total(cells)).toBe(4);
        // 1 March 2024 was a Friday, the 2nd a Saturday.
        const byDay = new Map<number, number>();
        for (const cell of cells) byDay.set(cell.dow, (byDay.get(cell.dow) ?? 0) + cell.value);
        expect(Object.fromEntries(byDay)).toEqual({ 5: 3, 6: 1 });
    });
});

describe('getSearchDays', () => {
    const BOTH_DAYS = [
        { date: '2024-03-01', value: 1 },
        { date: '2024-03-02', value: 1 },
    ];

    it('counts every search per day, a followed result aside', async () => {
        expect(await getSearchDays()).toEqual(BOTH_DAYS);
        expect(await getSearchDays('  ')).toEqual(BOTH_DAYS);
    });

    it('keeps the searches containing a word, case aside', async () => {
        expect(await getSearchDays('BIKE')).toEqual(BOTH_DAYS);
        expect(await getSearchDays('chain')).toEqual([]);
    });

    it('reads the word as plain text, never as a pattern or as SQL', async () => {
        expect(await getSearchDays('%')).toEqual([]);
        expect(await getSearchDays("x' OR '1'='1")).toEqual([]);
    });
});

describe('getOldestEntry', () => {
    it('finds the first entry left, ads aside', async () => {
        const oldest = await getOldestEntry();
        expect(oldest).toMatchObject({
            service: 'youtube',
            action: 'watched',
            label: 'How Tides Work',
        });
        expect(oldest?.at.startsWith('2024-03-01')).toBe(true);
    });
});

describe('a window', () => {
    const range = { startDate: '2024-03-01', endDate: '2024-03-01' };

    it('narrows every figure to its days', async () => {
        expect(await getActivitySummary(range)).toMatchObject({
            entries: 4,
            firstDate: '2024-03-01',
            lastDate: '2024-03-01',
        });
        expect(await getActivityPoints(range)).toHaveLength(4);
        const hours = await getWeekHours(null, range);
        expect(hours.reduce((sum, cell) => sum + cell.value, 0)).toBe(4);
        expect(await getSearchDays('', range)).toEqual([{ date: '2024-03-01', value: 1 }]);
        expect((await getSearchNames(8, range)).made).toBe(1);

        const whole = await getYouTubeNames();
        const one = await getYouTubeNames(8, range);
        const other = await getYouTubeNames(8, { startDate: '2024-03-02', endDate: '2024-03-02' });
        expect(one.watched + other.watched).toBe(whole.watched);
        expect(one.ads + other.ads).toBe(whole.ads);

        const count = (rows: { entries: number }[]) =>
            rows.reduce((sum, row) => sum + row.entries, 0);
        const { located } = await getActivitySummary(range);
        expect(count(await getLocationSources(range))).toBe(located);
        expect(count(await getPlacedSpots(undefined, range))).toBe(located);
    });
});
