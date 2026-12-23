import { describe, expect, it } from 'vitest';
import type { DayViewing, SeriesDay } from '#lib/data/queries/watchingGuideQueries.ts';
import { seriesSpansChart } from './d3/seriesSpans';
import {
    appleTvRowListing,
    exportLength,
    longestViewing,
    netflixRowListing,
    primeRowListing,
    runRows,
    seriesSpans,
    viewingMarks,
} from './watchingGuide';

const viewing = (over: Partial<DayViewing> = {}): DayViewing => ({
    at: '2024-03-02 23:30:00',
    start: 1410,
    seconds: 3600,
    profile: 'Robin',
    title: 'The Harbour: Season 2: Low Tide (Episode 3)',
    show: 'The Harbour',
    season: 'Season 2',
    episode: 'Low Tide',
    episodeNumber: 3,
    device: null,
    country: null,
    autoplayed: true,
    ...over,
});

it('writes a length as the export does', () => {
    expect(exportLength(6067)).toBe('01:41:07');
});

describe('one row', () => {
    const value = (lines: ReturnType<typeof netflixRowListing>, key: string) =>
        lines.find((line) => line.key === key)?.value;

    it('is the one picked, or an invented one', () => {
        const lines = netflixRowListing(viewing());
        expect(value(lines, 'Duration')).toBe('01:00:00');
        expect(value(lines, 'Attributes')).toContain('Autoplayed');
        expect(value(lines, 'Country')).toBe('');
        expect(value(netflixRowListing(null), 'Title')).toContain('The Harbour');
    });

    it('breaks a long title over lines that stay level', () => {
        const lines = netflixRowListing(viewing());
        const at = lines.findIndex(({ key }) => key === 'Title');
        expect(lines[at]).toMatchObject({ indent: 1, value: 'The Harbour: Season 2: Low' });
        expect(lines[at].note).toBeUndefined();
        expect(lines[at + 1]).toMatchObject({
            indent: 1,
            value: `${' '.repeat(15)}Tide (Episode 3)`,
            note: expect.any(String),
        });
        expect(lines[at + 1].key).toBeUndefined();
    });

    it('is written the way each service does', () => {
        const prime = primeRowListing(viewing({ profile: 'Child', autoplayed: null }));
        expect(value(prime, 'Seconds Viewed')).toBe('3600');
        expect(value(prime, 'Profile Type')).toBe('CHILD');
        expect(value(prime, 'Is Autoplay')).toBe('Not Available');

        const apple = appleTvRowListing(viewing());
        expect(value(apple, 'Content Episode Name')).toBe('The Harbour');
        expect(value(apple, 'Content Title')).toBe('Low Tide');
        expect(value(apple, 'Feature Play Duration')).toBe('3600000');
    });

    it('has no episode for a film from Apple', () => {
        const film = { show: 'Paper Boats', season: null, episode: null, episodeNumber: null };
        const lines = appleTvRowListing(viewing(film));
        expect(value(lines, 'Content Title')).toBe('Paper Boats');
        expect(value(lines, 'Episode Number')).toBeUndefined();
    });
});

describe('one day', () => {
    it('stops a late one at midnight', () => {
        expect(viewingMarks([viewing()])).toMatchObject([
            { start: 1410, end: 1440, title: 'The Harbour' },
        ]);
    });

    it('opens on the longest', () => {
        expect(longestViewing([viewing({ seconds: 5 }), viewing(), viewing({ seconds: 9 })])).toBe(
            1
        );
        expect(longestViewing([])).toBe(-1);
    });
});

it('ranks the runs by episodes', () => {
    const run = { show: 'The Harbour', at: '2024-03-02 20:00:00', minutes: 200 };
    const rows = runRows([
        { ...run, episodes: 4 },
        { ...run, episodes: 2 },
    ]);
    expect(rows.map(({ figure, share }) => [figure, share])).toEqual([
        ['4 episodes', 1],
        ['2 episodes', 0.5],
    ]);
});

describe('the series day by day', () => {
    const day = (show: string, date: string, episodes: number): SeriesDay => ({
        show,
        date,
        episodes,
        minutes: episodes * 40,
    });
    const spans = seriesSpans([
        day('The Harbour', '2024-03-01', 2),
        day('Pebble', '2024-03-02', 1),
        day('The Harbour', '2024-03-10', 3),
    ]);

    it('run from their first day to their last, in the order they were started', () => {
        expect(spans.map(({ show, episodes, length }) => [show, episodes, length])).toEqual([
            ['The Harbour', 5, 10],
            ['Pebble', 1, 1],
        ]);
    });

    it('draw a lane each and a bar a day', () => {
        const chart = seriesSpansChart(spans, { width: 700 });
        expect(chart.textContent).toContain('The Harbour');
        expect(chart.querySelectorAll('rect[fill="var(--peak-watching)"]')).toHaveLength(3);
        expect(seriesSpansChart([]).textContent).toContain('No series');
    });
});
