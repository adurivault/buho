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
import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
import Page from './TimelineGuide.svelte';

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
    getSpeedDistribution: vi.fn(),
    getDayRaceSegments: vi.fn().mockResolvedValue(null),
}));
vi.mock('#lib/data/queries/positionsGuideQueries.ts', () => ({
    getTimelineSummary: vi.fn(),
    getDayPoints: vi.fn(),
    getRandomPoint: vi.fn(),
    getZoneHours: vi.fn().mockResolvedValue([]),
}));

import * as positionsQueries from '#lib/data/queries/positionsQueries.ts';
import * as guideQueries from '#lib/data/queries/positionsGuideQueries.ts';
import type { DayRow } from '#lib/data/geo/daysDataset.ts';

const STEP_TITLES = ['Three kinds of entry', 'One day of points', 'All the days'];

const day = (date: string, km: number, segmentCount: number) =>
    ({ day: date, kmTraveled: km, segmentCount }) as DayRow;

useGuidePage();

describe('Timeline guide', () => {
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

            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
            expect(guideQueries.getTimelineSummary).not.toHaveBeenCalled();
        });

        it('points on to the Explorer and the page of more charts', () => {
            render(Page);
            expect(screen.getByRole('link', { name: 'More charts' })).toHaveAttribute(
                'href',
                '/positions/others'
            );
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('positions', { 'google-timeline': 2_600 });
            geoEnrichment.daysVersion = 1;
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
            vi.mocked(positionsQueries.getSpeedDistribution).mockResolvedValue({
                bins: [0, 10, 20, 10],
                maxKmh: 300,
                medianKmh: 2.4,
                totalLegs: 40,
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
                expect(coverage()).toMatch(/covers .+ km along the points over 3 days, between/)
            );
            await waitFor(() =>
                expect(prose('positions-kinds')).toContain(
                    fold(`120 visits, 80 activities and ${(2_400).toLocaleString()} points here.`)
                )
            );
            await waitFor(() => expect(prose('positions-day')).toContain('2 points and'));
            expect(prose('positions-days')).toContain('over 3 days here.');
        });
    });
});
