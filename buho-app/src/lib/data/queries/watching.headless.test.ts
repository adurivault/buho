// Headless tests of the Watching module's SQL against the real engine: rows are
// invented, and go in through the table's own import path.
import { beforeEach, describe, expect, it } from 'vitest';
import { dropTable, insertRows, query, VIEWINGS_TABLE } from '../db';
import { useHeadlessEngine } from '../db/headless.testutil';
import { readTitle } from '../sources/netflix/titles';
import type { Viewing } from '#lib/types/watching.ts';
import { getYearData, getYearQuarters, type LoadedModules } from './calendarQueries';
import { getProfiles, setCountedProfiles } from './profiles';
import { getTimelapseRows } from './timelapseQueries';
import {
    getDayViewings,
    getRuns,
    getSeriesDays,
    getShowMonths,
    getWatchingDays,
    getWatchingPlaces,
    getWatchingSummary,
    getWatchingWeek,
} from './watchingGuideQueries';
import { getViewingBasePoints } from './watchingQueries';

useHeadlessEngine();

const viewing = (at: string, minutes: number, title: string, over: Partial<Viewing> = {}) => ({
    source: 'netflix' as const,
    timestamp: at,
    date: at.slice(0, 10),
    profile: 'Robin',
    title,
    ...readTitle(title),
    secondsWatched: minutes * 60,
    device: 'Living Room Smart TV',
    deviceFamily: 'TV' as const,
    country: 'FR',
    autoplayed: false,
    ...over,
});
const harbour = (episode: number) => `The Harbour: Season 1: Part ${episode} (Episode ${episode})`;

const ROWS: Viewing[] = [
    // Three in a row, the middle one left and taken up again.
    viewing('2024-03-02 22:30:00', 45, harbour(1)),
    viewing('2024-03-02 23:16:00', 20, harbour(2), { autoplayed: true }),
    viewing('2024-03-02 23:40:00', 25, harbour(2)),
    viewing('2024-03-03 00:06:00', 45, harbour(3), { autoplayed: true }),
    // Another evening, and nothing in a row.
    viewing('2024-03-09 21:00:00', 45, harbour(4)),
    viewing('2024-03-09 22:30:00', 45, harbour(5)),
    viewing('2024-04-01 14:00:00', 90, 'Two Weeks in Lisbon', { deviceFamily: 'Tablet' }),
    viewing('2024-03-02 22:40:00', 30, 'Pebble: Season 1: Sand (Episode 1)', {
        profile: 'Sacha',
        country: null,
        deviceFamily: 'Phone',
    }),
];

const loaded = { watching: true } as LoadedModules;

beforeEach(async () => {
    await dropTable('viewing_records');
    await insertRows(VIEWINGS_TABLE, ROWS);
});

describe('the table', () => {
    it('takes the same export twice for one', async () => {
        await insertRows(VIEWINGS_TABLE, ROWS);
        expect((await getWatchingSummary('netflix')).viewings).toBe(ROWS.length);
    });
});

describe('the profiles that count', () => {
    it('are all of them until some are set aside', async () => {
        expect(await getProfiles()).toEqual([
            { source: 'netflix', name: 'Robin', minutes: 315, counted: true },
            { source: 'netflix', name: 'Sacha', minutes: 30, counted: true },
        ]);
    });

    it('leave the others out of every view, a newer export of the account included', async () => {
        await setCountedProfiles('netflix', ['Robin']);
        await insertRows(VIEWINGS_TABLE, [
            viewing('2024-05-01 20:00:00', 30, harbour(6)),
            viewing('2024-05-01 20:00:00', 30, 'Pebble: Season 1: Foam (Episode 2)', {
                profile: 'Sacha',
            }),
        ]);

        expect((await getProfiles()).map(({ name, counted }) => [name, counted])).toEqual([
            ['Robin', true],
            ['Sacha', false],
        ]);
        expect(await query('SELECT DISTINCT profile FROM viewings')).toEqual([
            { profile: 'Robin' },
        ]);
        await setCountedProfiles('netflix', ['Robin', 'Sacha']);
        expect((await getWatchingSummary('netflix')).profiles).toBe(2);
    });
});

describe('the guide', () => {
    it('adds the export up', async () => {
        expect(await getWatchingSummary('netflix')).toEqual({
            viewings: 8,
            minutes: 345,
            series: 2,
            films: 1,
            episodes: 6,
            profiles: 2,
            autoplayed: 2,
            resumed: 1,
        });
    });

    it('finds the episodes in a row, past midnight, an episode in two goes counted once', async () => {
        expect(await getRuns('netflix')).toEqual([
            { show: 'The Harbour', at: '2024-03-02 22:30:00', episodes: 3, minutes: 135 },
        ]);
    });

    it('opens a day in order, and only that day', async () => {
        const day = await getDayViewings('netflix', '2024-03-02');
        expect(day.map(({ start, profile }) => [start, profile])).toEqual([
            [1350, 'Robin'],
            [1360, 'Sacha'],
            [1396, 'Robin'],
            [1420, 'Robin'],
        ]);
        expect(await getWatchingDays('netflix')).toEqual([
            { date: '2024-03-02', value: 120 },
            { date: '2024-03-03', value: 45 },
            { date: '2024-03-09', value: 90 },
            { date: '2024-04-01', value: 90 },
        ]);
    });

    it('shares an evening between its hours', async () => {
        const range = { startDate: '2024-03-02', endDate: '2024-03-02' };
        expect(await getWatchingWeek('netflix', range)).toEqual([
            // The last one runs five minutes into Sunday.
            { dow: 0, hour: 0, value: 5 },
            { dow: 6, hour: 22, value: 50 },
            { dow: 6, hour: 23, value: 65 },
        ]);
    });

    it('follows the series, the films left out', async () => {
        expect(await getSeriesDays('netflix', undefined, 1)).toEqual([
            { show: 'The Harbour', date: '2024-03-02', episodes: 2, minutes: 90 },
            { show: 'The Harbour', date: '2024-03-03', episodes: 1, minutes: 45 },
            { show: 'The Harbour', date: '2024-03-09', episodes: 2, minutes: 90 },
        ]);
        expect(await getShowMonths('netflix')).toEqual([
            { name: 'The Harbour', month: '2024-03-01', value: 225 },
            { name: 'Pebble', month: '2024-03-01', value: 30 },
        ]);
        const { devices } = await getWatchingPlaces('netflix');
        expect(devices.map(({ name }) => name)).toEqual(['TV', 'Tablet', 'Phone']);
    });
});

describe('with another service', () => {
    // At the same time, which one person cannot do, and a table can.
    beforeEach(async () => {
        await insertRows(VIEWINGS_TABLE, [
            viewing('2024-03-02 22:30:00', 60, 'Paper Boats', {
                source: 'apple-tv',
                profile: '',
                country: null,
                autoplayed: null,
            }),
            viewing('2024-03-02 23:31:00', 50, harbour(6), { source: 'apple-tv', profile: '' }),
        ]);
    });

    it('keeps each guide to its own rows', async () => {
        expect((await getWatchingSummary('netflix')).viewings).toBe(ROWS.length);
        expect(await getWatchingSummary('apple-tv')).toMatchObject({
            viewings: 2,
            minutes: 110,
            series: 1,
            films: 1,
        });
        expect(await getDayViewings('apple-tv', '2024-03-02')).toHaveLength(2);
        expect(await getWatchingDays('apple-tv')).toEqual([{ date: '2024-03-02', value: 110 }]);
        expect(await getRuns('apple-tv')).toEqual([]);
        expect(await getWatchingDays('prime-video')).toEqual([]);
    });

    it('leaves the others alone when one’s profiles are set aside', async () => {
        await setCountedProfiles('netflix', ['Robin']);
        expect((await getWatchingSummary('apple-tv')).viewings).toBe(2);
    });

    it('tells them apart in the Explorer', async () => {
        const points = await getViewingBasePoints();
        expect(points.filter(({ fSource }) => fSource === 'apple-tv')).toMatchObject([
            { fProfile: 'Unknown', fAutoplay: 'Unknown', fCountry: 'Unknown' },
            { fProfile: 'Unknown', fShow: 'The Harbour' },
        ]);
    });
});

it('gives the Explorer a film without a season and an episode with its number', async () => {
    const points = await getViewingBasePoints();
    expect(points[0]).toMatchObject({
        fShow: 'The Harbour',
        fSeason: 'Season 1',
        fEpisode: '1. Part 1',
        fKind: 'Series',
        fAutoplay: 'False',
        mins: 45,
    });
    expect(points.at(-1)).toMatchObject({ fKind: 'Films', fSeason: '', fEpisode: '' });
    expect(points.find(({ fProfile }) => fProfile === 'Sacha')?.fCountry).toBe('Unknown');
});

describe('across the modules', () => {
    it('counts minutes a day, and the quarter-hours an episode ran through', async () => {
        const { watching } = await getYearData(2024, loaded);
        expect(watching?.[0]).toEqual({ date: '2024-03-02', value: 120 });
        const quarters = await getYearQuarters(2024, loaded);
        expect(quarters.watching?.filter(({ date }) => date === '2024-03-09')).toEqual(
            [84, 85, 86, 90, 91, 92].map((quarter) => ({ date: '2024-03-09', quarter, value: 15 }))
        );
    });

    it('fills the timelapse', async () => {
        const { amounts, tallies, hours } = await getTimelapseRows(loaded);
        expect(amounts.watched).toHaveLength(4);
        expect(tallies.shows?.labels.toSorted()).toEqual([
            'Pebble',
            'The Harbour',
            'Two Weeks in Lisbon',
        ]);
        expect(Array.from(hours.watching?.name ?? [])).toContain(22);
    });
});
