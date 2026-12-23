import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDurationLong } from '#lib/utils/duration.ts';
import {
    coverage,
    figures,
    fold,
    loadRows,
    placeholders,
    prose,
    useGuidePage,
} from '#lib/guide/page.testutil.ts';
import AppleTvGuide from './AppleTvGuide.svelte';
import NetflixGuide from './NetflixGuide.svelte';
import PrimeVideoGuide from './PrimeVideoGuide.svelte';

// Canvas: none of it in jsdom.
vi.mock('#lib/components/visualizations/ConstellationChart.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/visualizations/BarChartRace.svelte', () => ({ default: () => {} }));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));
vi.mock('#lib/visualizations/d3/weekHour.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/visualizations/d3/weekHour.ts')>()),
    weekHourChart: () => document.createElement('div'),
}));

vi.mock('#lib/data/queries/watchingGuideQueries.ts', () => ({
    RUN_GAP_MINUTES: 15,
    getWatchingSummary: vi.fn(),
    getWatchingDays: vi.fn(),
    getWatchingPlaces: vi.fn(),
    getRuns: vi.fn(),
    getSeriesDays: vi.fn().mockResolvedValue([]),
    getViewingPoints: vi.fn().mockResolvedValue([]),
    getDayViewings: vi.fn(),
    getWatchingWeek: vi.fn().mockResolvedValue([{ dow: 6, hour: 22, value: 90 }]),
    getShowMonths: vi
        .fn()
        .mockResolvedValue([{ name: 'The Harbour', month: '2024-03-01', value: 120 }]),
}));

import * as queries from '#lib/data/queries/watchingGuideQueries.ts';

const viewing = {
    at: '2024-03-02 20:00:00',
    start: 1200,
    seconds: 2400,
    profile: 'Robin',
    title: 'The Harbour: Season 1: Rain (Episode 1)',
    show: 'The Harbour',
    season: 'Season 1',
    episode: 'Rain',
    episodeNumber: 1,
    device: 'Living Room Smart TV',
    country: 'FR',
    autoplayed: false,
};

useGuidePage();

function mockExport() {
    vi.mocked(queries.getWatchingSummary).mockResolvedValue({
        viewings: 8,
        minutes: 345,
        series: 2,
        films: 1,
        episodes: 6,
        profiles: 2,
        autoplayed: 2,
        resumed: 1,
    });
    vi.mocked(queries.getWatchingDays).mockResolvedValue([{ date: '2024-03-02', value: 90 }]);
    vi.mocked(queries.getWatchingPlaces).mockResolvedValue({
        devices: [{ name: 'TV', minutes: 300 }],
        profiles: [
            { name: 'Robin', minutes: 315 },
            { name: 'Sacha', minutes: 30 },
        ],
    });
    vi.mocked(queries.getRuns).mockResolvedValue([
        { show: 'The Harbour', at: '2024-03-02 22:30:00', episodes: 3, minutes: 135 },
    ]);
    vi.mocked(queries.getDayViewings).mockResolvedValue([
        viewing,
        { ...viewing, start: 1245, seconds: 60, title: 'Two Weeks in Lisbon' },
    ]);
}

describe('the Netflix guide', () => {
    describe('before any export is loaded', () => {
        it('reads as an article, on an invented row, and quotes no figure', () => {
            render(NetflixGuide);
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Netflix account export' })
            ).toBeInTheDocument();
            expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3);
            expect(screen.getByRole('group', { name: 'An example viewing' })).toHaveTextContent(
                'The Harbour: Season 2: Low Tide (Episode 3)'
            );
            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('watching', { netflix: 8 });
            mockExport();
        });

        it('says what a row is, and what the export holds', async () => {
            render(NetflixGuide);
            await waitFor(() => expect(prose('watching-row')).toContain('6 episodes of 2 series'));
            expect(prose('watching-row')).toContain('1 row came back to a title already started');
            expect(prose('watching-row')).toContain('2 profiles count here');
            expect(prose('watching-row')).toContain('a TV most of the time here');
        });

        it('says how long was watched, and in how many viewings', async () => {
            render(NetflixGuide);
            await waitFor(() => expect(coverage()).toContain('8 viewings'));
            expect(coverage()).toContain(`${formatDurationLong(90)} watched`);
        });

        it('counts the episodes in a row', async () => {
            render(NetflixGuide);
            await waitFor(() =>
                expect(prose('watching-evening')).toContain(
                    'It happened 1 time here, the longest with 3 episodes of The Harbour'
                )
            );
        });

        it('shows the row of the viewing picked on its day', async () => {
            render(NetflixGuide);
            const listing = await screen.findByRole('group', {
                name: 'The viewing you picked, as the file has it',
            });
            await waitFor(() => expect(fold(listing.textContent)).toContain('(Episode 1)'));
            await fireEvent.keyDown(
                screen.getByRole('slider', { name: /^Everything watched on/ }),
                { key: 'ArrowRight' }
            );
            await waitFor(() =>
                expect(fold(listing.textContent)).toContain('Title = Two Weeks in Lisbon')
            );
        });
    });
});

describe('the Prime Video guide', () => {
    it('reads as an article before any export', () => {
        render(PrimeVideoGuide);
        expect(
            screen.getByRole('heading', { level: 1, name: 'Inside a Prime Video viewing history' })
        ).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'An example viewing' })).toHaveTextContent(
            'Low Tide-The Harbour'
        );
        expect(figures()).toHaveLength(0);
    });

    it('reads its own rows, and tells the kinds of profile apart', async () => {
        loadRows('watching', { netflix: 100, 'prime-video': 8 });
        mockExport();
        render(PrimeVideoGuide);
        await waitFor(() => expect(prose('watching-row')).toContain('6 episodes of 2 series'));
        expect(vi.mocked(queries.getWatchingSummary).mock.calls.at(-1)?.[0]).toBe('prime-video');
        expect(vi.mocked(queries.getWatchingWeek).mock.calls.at(-1)?.[0]).toBe('prime-video');
        expect(screen.getByRole('region', { name: 'Kinds of profile' })).toBeInTheDocument();
    });
});

describe('the Apple TV guide', () => {
    it('reads as an article before any export', () => {
        render(AppleTvGuide);
        expect(
            screen.getByRole('heading', { level: 1, name: 'Inside an Apple TV viewing history' })
        ).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'An example row' })).toHaveTextContent(
            'Content Episode Name = The Harbour'
        );
        expect(figures()).toHaveLength(0);
    });

    it('has devices, and no profile to tell apart', async () => {
        loadRows('watching', { 'apple-tv': 8 });
        mockExport();
        render(AppleTvGuide);
        await waitFor(() => expect(prose('watching-row')).toContain('6 episodes of 2 series'));
        expect(screen.getByRole('region', { name: 'Devices' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: /profile/i })).not.toBeInTheDocument();
    });

    it('says when the rows loaded are another service’s', async () => {
        loadRows('watching', { netflix: 8 });
        mockExport();
        vi.mocked(queries.getWatchingSummary).mockResolvedValue({
            viewings: 0,
            minutes: 0,
            series: 0,
            films: 0,
            episodes: 0,
            profiles: 0,
            autoplayed: 0,
            resumed: 0,
        });
        render(AppleTvGuide);
        await waitFor(() =>
            expect(document.body).toHaveTextContent(/Drawn once Apple TV viewings are loaded/)
        );
    });
});
