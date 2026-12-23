import { render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import {
    coverage,
    figures,
    fold,
    loadRows,
    placeholders,
    prose,
    useGuidePage,
} from '#lib/guide/page.testutil.ts';
import TracksGuide from './TracksGuide.svelte';
import type { TrackSource, TrackSummary } from '#lib/data/queries/positionsGuideQueries.ts';
import { formatKm } from '#lib/utils/format.ts';

// A real map needs WebGL and the network; the charts draw real SVG.
vi.mock('#lib/components/visualizations/guide/DayPointsMap.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/visualizations/guide/SpeedDistributionChart.svelte', () => ({
    default: () => {},
}));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));

vi.mock('#lib/data/queries/positionsGuideQueries.ts', () => ({
    OUTING_GAP_MINUTES: 10,
    getTrackSummary: vi.fn(),
    getOutings: vi.fn(),
    getTrackDays: vi.fn(),
    getTrackDayPoints: vi.fn(),
}));

vi.mock('#lib/data/queries/positionsQueries.ts', () => ({ getSpeedDistribution: vi.fn() }));

import * as queries from '#lib/data/queries/positionsGuideQueries.ts';
import { getSpeedDistribution } from '#lib/data/queries/positionsQueries.ts';

const renderGuide = (source: TrackSource) => render(TracksGuide, { props: { source } });

const SUMMARY: TrackSummary = {
    points: 4_000,
    visits: 0,
    places: 0,
    outings: 3,
    days: 2,
    firstDate: '2024-03-01',
    lastDate: '2024-03-02',
    km: 31,
    movingHours: 2.5,
    withHeart: 3_000,
    withAltitude: 4_000,
};

function mockExport() {
    loadRows('positions', { garmin: 4_000 });
    vi.mocked(queries.getTrackSummary).mockResolvedValue(SUMMARY);
    vi.mocked(queries.getOutings).mockResolvedValue([
        {
            start: '2024-03-01 08:00:00',
            end: '2024-03-01 08:50:00',
            date: '2024-03-01',
            sport: 'running',
            km: 10,
            seconds: 3_000,
            points: 2_000,
            heart: 150,
        },
        {
            start: '2024-03-01 18:00:00',
            end: '2024-03-01 18:40:00',
            date: '2024-03-01',
            sport: 'cycling',
            km: 15,
            seconds: 2_400,
            points: 1_000,
            heart: null,
        },
        {
            start: '2024-03-02 07:00:00',
            end: '2024-03-02 07:30:00',
            date: '2024-03-02',
            sport: 'running',
            km: 20,
            seconds: 1_800,
            points: 1_000,
            heart: 145,
        },
    ]);
    vi.mocked(queries.getTrackDays).mockResolvedValue([
        { date: '2024-03-01', value: 25 },
        { date: '2024-03-02', value: 20 },
    ]);
    vi.mocked(getSpeedDistribution).mockResolvedValue({
        bins: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 20],
        maxKmh: 300,
        medianKmh: 11.4,
        totalLegs: 30,
    });
    vi.mocked(queries.getTrackDayPoints).mockResolvedValue([
        {
            at: '2024-03-01 08:00:00',
            minute: 480,
            lat: 45,
            lon: 5,
            meters: 500,
            city: null,
            seconds: 60,
            kmh: 11,
            heart: 140,
            altitude: 200,
            stationary: false,
        },
        {
            at: '2024-03-01 08:01:00',
            minute: 481,
            lat: 45.001,
            lon: 5.001,
            meters: 500,
            city: null,
            seconds: 60,
            kmh: 12,
            heart: 150,
            altitude: 202,
            stationary: false,
        },
    ]);
}

useGuidePage();

describe('the guides of recorded tracks', () => {
    describe('before any export is loaded', () => {
        it('gives each source its own article', () => {
            renderGuide('garmin');
            expect(
                screen.getByRole('heading', { level: 1, name: 'GPS tracks in a Garmin export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(['One file per activity', 'One day of outings', 'Every outing']);
        });

        it('reads Garmin’s binary records out without JSON punctuation, in FIT’s units', () => {
            renderGuide('garmin');
            const record = screen.getByRole('group', {
                name: 'A record of an activity file, decoded',
            });
            expect(record).toHaveTextContent(/position_lat\s+582881942/);
            expect(record).toHaveTextContent('Seconds since 31 December 1989, in UTC');
            expect(record.textContent).not.toMatch(/[{}"]/);
        });

        it('shows Strava’s point as the GPX file writes it', () => {
            renderGuide('strava');
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Strava archive' })
            ).toBeInTheDocument();
            const point = screen.getByRole('group', { name: 'A point of a GPX file' });
            expect(point).toHaveTextContent('<trkpt lat="48.8566000" lon="2.3522000">');
            expect(point).toHaveTextContent('<gpxtpx:hr>141</gpxtpx:hr>');
        });

        it('tells Arc’s visits from its trips, in parts of its own', () => {
            renderGuide('arc');
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(['Visits and trips', 'One day', 'Every trip']);
            const item = screen.getByRole('group', { name: 'A trip of an Arc export' });
            expect(item).toHaveTextContent('"isVisit": false');
            expect(item).toHaveTextContent('The time zone, sample by sample');
        });

        it('tells Dawarich’s stays from its silences, and names no activity', () => {
            renderGuide('dawarich');
            expect(
                screen.getByRole('group', { name: 'A point of a Dawarich export' })
            ).toHaveTextContent('"ssid": "Cafe guest",');
            expect(prose('positions-file')).toContain('stays are the silences');
            expect(prose('positions-days')).toContain('the export never says how you moved');
            expect(screen.queryByText('Trips by activity, in kilometres.')).toBeNull();
        });

        it('quotes no figure, only places for them, and offers no sample', () => {
            renderGuide('strava');
            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
            expect(screen.queryByRole('button', { name: 'Draw it with the sample' })).toBeNull();
            expect(queries.getTrackSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        it('reads the source’s own rows and fits every sentence to them', async () => {
            mockExport();
            renderGuide('garmin');
            await waitFor(() =>
                expect(coverage()).toMatch(/covers .+ km of tracks over 2 days, between/)
            );
            expect(queries.getTrackSummary).toHaveBeenCalledWith('garmin', undefined);
            expect(prose('positions-file')).toContain(
                '3 of them here, and 75% of the points have a heart rate'
            );
            await waitFor(() =>
                expect(prose('positions-day')).toContain('2 points and 1 km on the day shown.')
            );
            // The fuller of the two days opens first.
            expect(queries.getTrackDayPoints).toHaveBeenCalledWith('garmin', '2024-03-01');
            expect(prose('positions-days')).toContain('under 11 km/h');
            expect(prose('positions-days')).toContain(
                '2 sports here, the most ground covered running, 30 km'
            );
            expect(prose('positions-days')).toContain('20 km of running');
            expect(prose('positions-days')).toContain(fold(`in a day is ${formatKm(25)}, on`));
        });

        it('opens the day of the longest outing on request', async () => {
            mockExport();
            renderGuide('garmin');
            // The first is the longest outing's, the other the farthest day's.
            const [button] = await screen.findAllByRole('button', { name: 'Show that day' });
            button.click();
            await waitFor(() =>
                expect(queries.getTrackDayPoints).toHaveBeenLastCalledWith('garmin', '2024-03-02')
            );
        });
    });
});
