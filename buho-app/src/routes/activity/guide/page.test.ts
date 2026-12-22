import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    coverage,
    figures,
    fold,
    loadRows,
    placeholders,
    prose,
    useGuidePage,
} from '#lib/guide/page.testutil.ts';
import Page from './+page.svelte';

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

const STEP_TITLES = ['One entry', 'Searches and videos', 'Times without a time zone'];

useGuidePage();

describe('Google activity guide', () => {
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
        });

        it('quotes no figure from an export it has not seen', () => {
            render(Page);
            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
            expect(coverage()).toContain(
                'This analysis covers … entries (from … services) over … days, between … and ….'
            );
            expect(queries.getActivitySummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('activity', { 'google-activity': 8 });
            vi.mocked(queries.getActivitySummary).mockResolvedValue({
                entries: 8,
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
                { date: '2024-03-01', value: 3 },
                { date: '2024-03-03', value: 5 },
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
                { date: '2024-03-01', value: 1 },
                { date: '2024-03-03', value: 2 },
            ]);
            vi.mocked(queries.getWeekHours).mockResolvedValue([{ dow: 5, hour: 20, value: 8 }]);
        });

        it('puts the export’s own figures inside the sentences, in colour', async () => {
            render(Page);
            await waitFor(() =>
                expect(coverage()).toMatch(
                    /covers \d+ entries \(from 3 services\) over \d+ days, between/
                )
            );
            expect(prose('activity-entry')).toContain('most often “From your device”');
            expect(prose('activity-searches')).toContain('3 here, 2 of them different');
            expect(prose('activity-searches')).toContain('“bike repair”, 2 times');
            expect(prose('activity-searches')).toContain(
                '3 here, 2 different, most often from Ocean Notes'
            );
            expect(prose('activity-searches')).toContain('“How Tides Work” has 2');
            expect(prose('activity-searches')).toContain('Google Ads: 1 here');
            expect(prose('activity-days')).toContain('1 entry on the day shown,');
            expect(prose('activity-days')).toContain('busiest on Fridays around 20:00');
            expect(prose('activity-days')).toContain('“Searched for tide tables”, on');
            expect(prose('activity-days')).toContain(
                'doesn’t say which: 1 of the 3 days from the first entry to the last.'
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
            await waitFor(() => expect(queries.getSearchDays).toHaveBeenCalledWith('', undefined));
            const input = await screen.findByRole('searchbox', {
                name: 'Keep the searches containing a word',
            });
            await fireEvent.input(input, { target: { value: 'tide' } });
            await waitFor(() =>
                expect(queries.getSearchDays).toHaveBeenCalledWith('tide', undefined)
            );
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
            await waitFor(() => expect(queries.getWeekHours).toHaveBeenCalledWith(null, undefined));
            await fireEvent.click(await screen.findByRole('button', { name: 'YouTube' }));
            await waitFor(() =>
                expect(queries.getWeekHours).toHaveBeenCalledWith('youtube', undefined)
            );
        });
    });
});
