import { render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TracksGuide from './TracksGuide.svelte';
import type { TrackSource, TrackSummary } from '#lib/data/queries/positionsGuideQueries.ts';
import { formatKm } from '#lib/visualizations/positionsGuide.ts';

const state = vi.hoisted(() => ({ positions: false }));

// jsdom lays nothing out, so it has no scrolling to do.
Element.prototype.scrollIntoView = () => {};

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { positions: state.positions };
        },
        get isLoading() {
            return false;
        },
        isSample: () => false,
    },
}));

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
    getTrackSpeeds: vi.fn(),
    getTrackDayPoints: vi.fn(),
    getSegmentsBySource: vi.fn().mockResolvedValue([]),
}));

import * as queries from '#lib/data/queries/positionsGuideQueries.ts';

const renderGuide = (source: TrackSource) => render(TracksGuide, { props: { source } });

const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a step, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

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

function mockExport(summary: Partial<TrackSummary> = {}) {
    state.positions = true;
    vi.mocked(queries.getTrackSummary).mockResolvedValue({ ...SUMMARY, ...summary });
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
        { date: '2024-03-01', km: 25, points: 3_000 },
        { date: '2024-03-02', km: 20, points: 1_000 },
    ]);
    vi.mocked(queries.getTrackSpeeds).mockResolvedValue({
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

describe('the guides of recorded tracks', () => {
    beforeEach(() => {
        state.positions = false;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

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
            expect(prose('positions-file')).toContain('2³¹ of them to 180°');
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
            expect(prose('positions-day')).toContain('the long marks are visits');
            const item = screen.getByRole('group', { name: 'A trip of an Arc export' });
            expect(item).toHaveTextContent('"isVisit": false');
            expect(item).toHaveTextContent('The time zone, sample by sample');
        });

        it('quotes no figure, only places for them, and offers no sample', () => {
            renderGuide('strava');
            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(screen.queryByRole('button', { name: 'Draw it with the sample' })).toBeNull();
            expect(queries.getTrackSummary).not.toHaveBeenCalled();
        });

        it('offers one guide per source, the one on screen marked', () => {
            renderGuide('arc');
            const picker = screen.getByRole('navigation', { name: 'Guides by source' });
            expect(within(picker).getByRole('link', { current: 'page' })).toHaveTextContent('Arc');
        });
    });

    describe('with an export', () => {
        it('reads the source’s own rows and fits every sentence to them', async () => {
            mockExport();
            renderGuide('garmin');
            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /covers .+ km of tracks over 2 days, between/
                )
            );
            expect(queries.getTrackSummary).toHaveBeenCalledWith('garmin', undefined);
            expect(prose('positions-file')).toContain(
                'or the sport changes: 3 outings, and 75% of the points have a heart rate.'
            );
            await waitFor(() =>
                expect(prose('positions-day')).toContain('2 points and 1 km on the day shown.')
            );
            // The fuller of the two days opens first.
            expect(queries.getTrackDayPoints).toHaveBeenCalledWith('garmin', '2024-03-01');
            expect(prose('positions-days')).toContain('Half of the points here are under 11 km/h.');
            expect(prose('positions-days')).toContain(
                '2 sports here, the most ground covered running, 30 km.'
            );
            expect(prose('positions-days')).toContain('The longest outing is 20 km of running');
            expect(prose('positions-days')).toContain(
                'of the 2 days from the first to the last, 2 have one and 0 have none.'
            );
            expect(prose('positions-days')).toContain(
                fold(`The most ground covered in a day is ${formatKm(25)}, on`)
            );
        });

        it('opens the day of the longest outing on request', async () => {
            mockExport();
            renderGuide('garmin');
            const button = await screen.findByRole('button', { name: 'Show that day' });
            button.click();
            await waitFor(() =>
                expect(queries.getTrackDayPoints).toHaveBeenLastCalledWith('garmin', '2024-03-02')
            );
        });

        it('says so when none of the positions came from this source, and where they are', async () => {
            mockExport({ points: 0, visits: 0, outings: 0, days: 0, km: 0 });
            vi.mocked(queries.getTrackDays).mockResolvedValue([]);
            vi.mocked(queries.getSegmentsBySource).mockResolvedValue([
                { source: 'google-timeline', rows: 900 },
            ]);
            renderGuide('arc');
            await waitFor(() =>
                expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                    'None of the positions loaded comes from Arc, so the figures here stay empty: yours are in the guide for Google Timeline.'
                )
            );
            expect(queries.getTrackDayPoints).not.toHaveBeenCalled();
        });
    });
});
