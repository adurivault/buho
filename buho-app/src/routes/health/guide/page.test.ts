import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    coverage,
    figures,
    loadRows,
    placeholders,
    prose,
    useGuidePage,
} from '#lib/guide/page.testutil.ts';
import Page from './+page.svelte';

// A canvas jsdom does not have.
vi.mock('#lib/components/visualizations/SignalRaster.svelte', () => ({ default: () => {} }));

vi.mock('#lib/data/queries/healthGuideQueries.ts', () => ({
    getHealthSummary: vi.fn(),
    getHealthDays: vi.fn(),
    getDayReadings: vi.fn(),
    getHeartExtremes: vi.fn(),
}));
vi.mock('#lib/data/queries/healthQueries.ts', () => ({
    SLOT_MINUTES: 5,
    getHealthMetrics: vi.fn(),
    getHealthSlots: vi.fn().mockResolvedValue([]),
}));

import * as queries from '#lib/data/queries/healthGuideQueries.ts';
import * as healthQueries from '#lib/data/queries/healthQueries.ts';

const STEP_TITLES = ['Three signals', 'From one day to years'];

useGuidePage();

describe('health guide', () => {
    describe('before any export is loaded', () => {
        it('reads as an article: a title, then every step in order', () => {
            render(Page);
            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'Heart rate, stress and breathing in a Garmin export',
                })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('shows the rhythms first, on an invented half hour, then stress, then the decoded file', () => {
            render(Page);
            const caption = screen.getByText('An invented half hour.');
            const beats = screen.getByText(/^Invented beats/);
            const listing = screen.getByRole('group', {
                name: 'A few minutes of a monitoring file, decoded',
            });
            const follows = (a: Node, b: Node) =>
                Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
            expect(follows(caption, beats)).toBe(true);
            expect(follows(beats, listing)).toBe(true);
            expect(listing).toHaveTextContent(/stress_level_value\s+-2/);
            expect(listing.textContent).not.toMatch(/[{}"]/);
        });

        it('quotes no figure from an export it has not seen, only places for them', () => {
            render(Page);
            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
            expect(prose('health-days')).not.toContain('half of the readings');
            expect(queries.getHealthSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('health', { garmin: 8 });
            vi.mocked(queries.getHealthSummary).mockResolvedValue({
                signals: [
                    { metric: 'heart_rate', readings: 4, median: 61, everySeconds: 120 },
                    { metric: 'stress', readings: 4, median: 30, everySeconds: 180 },
                ],
                firstDate: '2024-03-01',
                lastDate: '2024-03-03',
            });
            vi.mocked(queries.getHealthDays).mockResolvedValue([
                { date: '2024-03-01', value: 3 },
                { date: '2024-03-03', value: 9 },
            ]);
            vi.mocked(queries.getDayReadings).mockResolvedValue([
                { metric: 'heart_rate', minute: 68, value: 50 },
                { metric: 'heart_rate', minute: 1234, value: 121 },
                { metric: 'stress', minute: 70, value: 12 },
            ]);
            vi.mocked(queries.getHeartExtremes).mockResolvedValue({
                high: 121,
                highAt: '2024-03-01 20:34:00',
                low: 50,
                lowAt: '2024-03-03 01:08:00',
            });
            vi.mocked(healthQueries.getHealthMetrics).mockResolvedValue([
                {
                    metric: 'heart_rate',
                    readings: 4,
                    firstDay: '2024-03-01',
                    lastDay: '2024-03-03',
                    low: 50,
                    median: 61,
                    high: 110,
                    peak: 121,
                },
            ]);
        });

        it('fits every sentence and the first half hour to the export', async () => {
            render(Page);
            await waitFor(() =>
                expect(coverage()).toMatch(/covers \d+ readings over 2 days, between/)
            );
            expect(prose('health-rhythms')).toContain(
                'heart rate every 2 minutes and stress every 3 minutes'
            );
            // The half hour opens where the day has both signals: 01:05.
            expect(await screen.findByText(/^Half an hour of .*, from 01:05/)).toBeInTheDocument();
            // The importer drops the negative scores, so no share of them is quoted.
            expect(prose('health-rhythms')).not.toContain('of the stress readings');
            expect(prose('health-days')).toContain('2 days here.');
            expect(prose('health-days')).toContain('121 bpm, on');
            expect(queries.getDayReadings).toHaveBeenCalledWith('2024-03-03');
            expect(healthQueries.getHealthSlots).toHaveBeenCalledWith(
                'heart_rate',
                undefined,
                'garmin'
            );
        });

        it('opens the day of the highest heart rate on request', async () => {
            render(Page);
            await fireEvent.click(await screen.findByRole('button', { name: 'Show that day' }));
            await waitFor(() =>
                expect(queries.getDayReadings).toHaveBeenLastCalledWith('2024-03-01')
            );
        });
    });
});
