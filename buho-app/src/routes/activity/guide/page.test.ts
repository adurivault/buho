import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';

const state = vi.hoisted(() => ({ activity: false, sample: false }));

Element.prototype.scrollIntoView = () => {};

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { activity: state.activity };
        },
        get isLoading() {
            return false;
        },
        isSample: () => state.sample,
    },
}));

// Canvas, WebGL and network: none of them in jsdom.
vi.mock('#lib/components/visualizations/ConstellationChart.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/visualizations/guide/DayPointsMap.svelte', () => ({ default: () => {} }));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));
vi.mock('#lib/visualizations/d3/weekHour.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/visualizations/d3/weekHour.ts')>()),
    weekHourChart: () => document.createElement('div'),
}));

vi.mock('#lib/data/queries/activityGuideQueries.ts', () => ({
    SPOT_LIMIT: 3000,
    getActivitySummary: vi.fn(),
    getActivityDays: vi.fn(),
    getActivityPoints: vi.fn().mockResolvedValue([]),
    getDayEntries: vi.fn(),
    getYouTubeNames: vi.fn(),
    getSearchNames: vi.fn(),
    getLocationSources: vi.fn(),
    getPlacedSpots: vi.fn(),
    getOldestEntry: vi.fn(),
    getSearchDays: vi.fn(),
    getWeekHours: vi.fn(),
}));

import * as queries from '#lib/data/queries/activityGuideQueries.ts';

const STEP_TITLES = ['One entry', 'Searches and videos', 'From one day to years'];

const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a step, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

describe('Google activity guide', () => {
    beforeEach(() => {
        state.activity = false;
        state.sample = false;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('before any export is loaded', () => {
        it('reads as an article: a title, then every step in order', () => {
            render(Page);
            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'Inside a Google My Activity export',
                })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('opens on one search as Takeout writes it, its location noted', () => {
            render(Page);
            const listing = screen.getByRole('group', { name: 'A search in a My Activity file' });
            expect(listing).toHaveTextContent('"title": "Searched for bike repair near me"');
            expect(listing).toHaveTextContent('"activityControls": ["Web & App Activity"]');
            expect(within(listing).getByText('Your approximate location')).toBeInTheDocument();
        });

        it('shows a video with nothing on how long it was watched', () => {
            render(Page);
            const listing = screen.getByRole('group', { name: 'A video in a My Activity file' });
            expect(listing).toHaveTextContent('"title": "Watched How Tides Work"');
            expect(within(listing).getByText('When. No duration anywhere.')).toBeInTheDocument();
            expect(prose('activity-searches')).toContain('There’s no duration');
        });

        it('quotes no figure from an export it has not seen', () => {
            render(Page);
            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                "One thing is missing: how long anything lasted. Yours has … entries from … services, since …. Let's explore what's in it."
            );
            expect(queries.getActivitySummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.activity = true;
            vi.mocked(queries.getActivitySummary).mockResolvedValue({
                entries: 8,
                days: 2,
                spanDays: 3,
                firstDate: '2024-03-01',
                lastDate: '2024-03-03',
                services: [
                    { service: 'youtube', entries: 4 },
                    { service: 'search', entries: 3 },
                    { service: 'maps', entries: 1 },
                ],
                located: 2,
                ads: 1,
            });
            vi.mocked(queries.getActivityDays).mockResolvedValue([
                { date: '2024-03-01', entries: 3 },
                { date: '2024-03-03', entries: 5 },
            ]);
            vi.mocked(queries.getDayEntries).mockResolvedValue([
                {
                    at: '2024-03-03 20:10:00',
                    minute: 1210,
                    service: 'youtube',
                    action: 'watched',
                    label: 'How Tides Work',
                    secondary: 'Ocean Notes',
                    isAd: false,
                },
            ]);
            vi.mocked(queries.getYouTubeNames).mockResolvedValue({
                channels: [{ name: 'Ocean Notes', entries: 3 }],
                replays: [{ name: 'How Tides Work', entries: 2 }],
                watched: 3,
                videos: 2,
                replayed: 1,
                ads: 1,
            });
            vi.mocked(queries.getSearchNames).mockResolvedValue({
                searches: [{ name: 'bike repair', entries: 2 }],
                sites: [],
                made: 3,
                distinct: 2,
                siteCount: 0,
            });
            vi.mocked(queries.getLocationSources).mockResolvedValue([
                { name: 'From your device', entries: 2 },
            ]);
            vi.mocked(queries.getPlacedSpots).mockResolvedValue([{ lat: 45, lon: 5, entries: 2 }]);
            vi.mocked(queries.getOldestEntry).mockResolvedValue({
                at: '2024-03-01 09:00:00',
                service: 'search',
                action: 'searched',
                label: 'tide tables',
            });
            vi.mocked(queries.getSearchDays).mockResolvedValue([
                { date: '2024-03-01', entries: 1 },
                { date: '2024-03-03', entries: 2 },
            ]);
            vi.mocked(queries.getWeekHours).mockResolvedValue([{ dow: 5, hour: 20, entries: 8 }]);
        });

        it('puts the export’s own figures inside the sentences, in colour', async () => {
            render(Page);
            await waitFor(() =>
                expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                    'Yours has 8 entries from 3 services, since'
                )
            );
            expect(prose('activity-entry')).toContain(
                'of the entries have one, most often “From your device”.'
            );
            expect(prose('activity-searches')).toContain(
                'Every search is listed exactly as typed: 3 here, 2 of them different.'
            );
            expect(prose('activity-searches')).toContain(
                'The most frequent is “bike repair”, 2 times.'
            );
            expect(prose('activity-searches')).toContain(
                'Every video watched is an entry, with its channel: 3 here, 2 different, most often from Ocean Notes.'
            );
            expect(prose('activity-searches')).toContain(
                'get three entries: “How Tides Work” has 2.'
            );
            expect(prose('activity-searches')).toContain('tagged From Google Ads: 1 here.');
            expect(prose('activity-days')).toContain('1 entry on the day shown.');
            expect(prose('activity-days')).toContain(
                'the most entries are on Fridays around 20:00.'
            );
            expect(prose('activity-days')).toContain('still has: “Searched for tide tables”, on');
            expect(prose('activity-days')).toContain(
                'Of the 3 days from the first entry to the last, 2 have at least one and 1 has none; the busiest,'
            );
            const values = [...document.querySelectorAll('.guide-value')].map(
                (node) => node.textContent
            );
            expect(values).toContain('8');
            expect(values).toContain('bike repair');
        });

        it('leaves out a figure that would say nothing', async () => {
            vi.mocked(queries.getSearchNames).mockResolvedValue({
                searches: [{ name: 'bike repair', entries: 1 }],
                sites: [],
                made: 1,
                distinct: 1,
                siteCount: 0,
            });
            render(Page);
            await waitFor(() => expect(prose('activity-searches')).toContain('1 here'));
            expect(prose('activity-searches')).not.toContain('The most frequent');
            expect(prose('activity-searches')).toContain(
                'When you clicked a result, there’s also a “Visited” entry with the site’s address.'
            );
        });

        it('opens a full day and lays its entries on a line', async () => {
            render(Page);
            expect(
                await screen.findByRole('slider', { name: /Every entry of/ })
            ).toBeInTheDocument();
            expect(queries.getDayEntries).toHaveBeenCalledWith('2024-03-03');
        });

        it('keeps a search as it was typed, and says when no result was followed', async () => {
            render(Page);
            const searches = await screen.findByRole('list', { name: 'Searched most often' });
            expect(within(searches).getByText('bike repair')).toBeInTheDocument();
            expect(searches).toHaveClass('verbatim');
            expect(
                screen.getByText('No result followed to a site outside Google.')
            ).toBeInTheDocument();
        });

        it('lays the searches with one word over the years', async () => {
            render(Page);
            await waitFor(() => expect(queries.getSearchDays).toHaveBeenCalledWith(''));
            const input = await screen.findByRole('searchbox', {
                name: 'Keep the searches containing a word',
            });
            await fireEvent.input(input, { target: { value: 'tide' } });
            await waitFor(() => expect(queries.getSearchDays).toHaveBeenCalledWith('tide'));
            await waitFor(() =>
                expect(fold(document.body.textContent)).toContain('3 searches with “tide”')
            );
        });

        it('says so when no search has the word', async () => {
            render(Page);
            const input = await screen.findByRole('searchbox', {
                name: 'Keep the searches containing a word',
            });
            vi.mocked(queries.getSearchDays).mockResolvedValue([]);
            await fireEvent.input(input, { target: { value: 'zebra' } });
            expect(await screen.findByText('No search contains “zebra”.')).toBeInTheDocument();
        });

        it('draws the week of one service when asked', async () => {
            render(Page);
            await waitFor(() => expect(queries.getWeekHours).toHaveBeenCalledWith(null));
            await fireEvent.click(await screen.findByRole('button', { name: 'YouTube' }));
            await waitFor(() => expect(queries.getWeekHours).toHaveBeenCalledWith('youtube'));
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            render(Page);
            await waitFor(() =>
                expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                    'The sample, an invented export, has 8 entries'
                )
            );
            expect(fold(document.querySelector('.lede')?.textContent)).not.toContain('Yours has');
        });
    });
});
