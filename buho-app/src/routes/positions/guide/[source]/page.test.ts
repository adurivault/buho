import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './TimelineGuide.svelte';

const state = vi.hoisted(() => ({ positions: false, sample: false, daysVersion: 0 }));

// jsdom lays nothing out, so it has no scrolling to do.
Element.prototype.scrollIntoView = () => {};

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return {
                listening: false,
                positions: state.positions,
                messages: false,
                activity: false,
                steps: false,
                health: false,
            };
        },
        get isLoading() {
            return false;
        },
        isSample: () => state.sample,
        get daysVersion() {
            return state.daysVersion;
        },
        geoVersion: 0,
        geoReady: false,
        geo: null,
    },
}));

// A real map needs WebGL and the network; the year strips draw real SVG.
vi.mock('#lib/components/visualizations/guide/DayPointsMap.svelte', () => ({
    // A component that draws nothing.
    default: () => {},
}));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));

vi.mock('#lib/data/queries/positionsQueries.ts', () => ({
    getDays: vi.fn(),
    getSpeedDistribution: vi.fn().mockResolvedValue(null),
    getDayRaceSegments: vi.fn().mockResolvedValue(null),
}));
vi.mock('#lib/data/queries/positionsGuideQueries.ts', () => ({
    getTimelineSummary: vi.fn(),
    getDayPoints: vi.fn(),
    getRandomPoint: vi.fn(),
    getZoneHours: vi.fn().mockResolvedValue([]),
    getSegmentsBySource: vi.fn().mockResolvedValue([]),
}));

import * as positionsQueries from '#lib/data/queries/positionsQueries.ts';
import * as guideQueries from '#lib/data/queries/positionsGuideQueries.ts';
import type { DayRecord } from '#lib/data/queries/positionsQueries.ts';

const STEP_TITLES = ['Three kinds of entry', 'One day of points', 'All the days'];

const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a step, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

const day = (date: string, km: number, segmentCount: number) =>
    ({ day: date, kmTraveled: km, segmentCount }) as DayRecord;

describe('Timeline guide', () => {
    beforeEach(() => {
        state.positions = false;
        state.sample = false;
        state.daysVersion = 0;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('before any export is loaded', () => {
        it('reads as an article: a title, then its parts in order', () => {
            render(Page);

            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Google Timeline export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('says where the file comes from, and what its three kinds are', () => {
            render(Page);
            expect(prose('positions-kinds')).toContain('Timeline is kept on the phone');
            expect(prose('positions-kinds')).toContain(
                'Visits and activities are Google’s guesses'
            );
        });

        it('shows one point of the file before any export, with its time', () => {
            render(Page);
            const point = screen.getByRole('group', { name: 'One point of the file' });
            expect(point).toHaveTextContent('"point": "geo:48.862000,2.330000"');
            expect(screen.getByText('08:45')).toBeInTheDocument();
        });

        it('opens the file on three entries, faded where they are Google’s reading', () => {
            render(Page);
            const listing = screen.getByRole('group', {
                name: 'Three entries of a Timeline export',
            });

            for (const field of ['"visit"', '"activity"', '"timelinePath"', '"point"']) {
                expect(listing).toHaveTextContent(field);
            }
            expect(listing).toHaveTextContent('"durationMinutesOffsetFromStartTime": "15"');
            expect(
                within(listing).getByText('One position: one tick on the day')
            ).toBeInTheDocument();
            expect(within(listing).getByText('A stay, as Google reads it')).toHaveClass('muted');
        });

        it('claims nothing about an export it has not seen, only places for its figures', () => {
            render(Page);

            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(guideQueries.getTimelineSummary).not.toHaveBeenCalled();
        });

        it('points on to the Explorer and the Others page', () => {
            render(Page);
            expect(screen.getByRole('link', { name: 'See Others' })).toHaveAttribute(
                'href',
                '/positions/others'
            );
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.positions = true;
            state.daysVersion = 1;
            vi.mocked(guideQueries.getTimelineSummary).mockResolvedValue({
                visits: 120,
                activities: 80,
                pathPoints: 2_400,
                firstDate: '2024-03-01',
                lastDate: '2024-03-03',
                visitHours: 3_600,
                activityHours: 200,
                places: 35,
                sources: ['google-timeline'],
            });
            vi.mocked(positionsQueries.getDays).mockResolvedValue([
                day('2024-03-01', 12, 40),
                day('2024-03-02', 3, 10),
                day('2024-03-03', 30, 90),
            ]);
            vi.mocked(guideQueries.getRandomPoint).mockResolvedValue({
                at: '2024-03-02 14:05:00',
                date: '2024-03-02',
                minute: 845,
                lat: 45.76,
                lon: 4.83,
                meters: null,
                city: 'Lyon',
            });
            vi.mocked(guideQueries.getDayPoints).mockResolvedValue([
                {
                    at: '2024-03-03 08:00:00',
                    minute: 480,
                    lat: 45.76,
                    lon: 4.83,
                    meters: 1_500,
                    city: 'Lyon',
                },
                {
                    at: '2024-03-03 08:15:00',
                    minute: 495,
                    lat: 45.77,
                    lon: 4.84,
                    meters: null,
                    city: 'Lyon',
                },
            ]);
        });

        it('opens a full day and lays its points on a line', async () => {
            render(Page);

            expect(
                await screen.findByRole('slider', { name: /Every point of/ })
            ).toBeInTheDocument();
            expect(guideQueries.getDayPoints).toHaveBeenCalledWith('2024-03-03');
        });

        it('draws one of your points, and can open its day', async () => {
            render(Page);

            expect(await screen.findByText('14:05')).toBeInTheDocument();
            const point = screen.getByRole('group', { name: 'One point of the file' });
            expect(point).toHaveTextContent('"point": "geo:45.760000,4.830000"');
            await fireEvent.click(screen.getByRole('button', { name: 'Open this day' }));
            await waitFor(() =>
                expect(guideQueries.getDayPoints).toHaveBeenLastCalledWith('2024-03-02')
            );
        });

        it('puts the export’s own figures inside the sentences, in colour', async () => {
            render(Page);

            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /covers .+ km along the points over 3 days, between/
                )
            );
            await waitFor(() =>
                expect(prose('positions-kinds')).toContain(
                    fold(`120 visits, 80 activities and ${(2_400).toLocaleString()} points here.`)
                )
            );
            expect(prose('positions-kinds')).toContain('drawn at random from the export');
            await waitFor(() => expect(prose('positions-day')).toContain('2 points and'));
            expect(prose('positions-days')).toContain('over 3 days here.');
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            render(Page);
            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /It reads the sample, an invented Timeline\./
                )
            );
        });
    });
});

describe('the guides by source', () => {
    afterEach(() => {
        vi.clearAllMocks();
        state.positions = false;
        state.daysVersion = 0;
    });

    it('offers one guide per source, Timeline’s marked', () => {
        render(Page);
        const picker = screen.getByRole('navigation', { name: 'Guides by source' });
        expect(
            within(picker)
                .getAllByRole('link')
                .map((link) => [link.textContent?.trim(), link.getAttribute('href')])
        ).toEqual([
            ['Google Timeline', '/positions/guide/google-timeline'],
            ['Garmin', '/positions/guide/garmin'],
            ['Strava', '/positions/guide/strava'],
            ['Arc', '/positions/guide/arc'],
        ]);
        expect(within(picker).getByRole('link', { current: 'page' })).toHaveTextContent(
            'Google Timeline'
        );
    });

    it('says so when none of the positions came from Timeline, and where they are', async () => {
        state.positions = true;
        state.daysVersion = 1;
        vi.mocked(guideQueries.getTimelineSummary).mockResolvedValue({
            visits: 0,
            activities: 0,
            pathPoints: 0,
            firstDate: null,
            lastDate: null,
            visitHours: 0,
            activityHours: 0,
            places: 0,
            sources: ['garmin'],
        });
        vi.mocked(guideQueries.getSegmentsBySource).mockResolvedValue([
            { source: 'garmin', rows: 3_000 },
        ]);
        vi.mocked(positionsQueries.getDays).mockResolvedValue([day('2024-03-01', 12, 40)]);
        render(Page);
        await waitFor(() =>
            expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                'None of the positions loaded comes from Google Timeline, so the figures here stay empty: yours are in the guide for Garmin.'
            )
        );
        expect(guideQueries.getDayPoints).not.toHaveBeenCalled();
    });
});
