import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';

const state = vi.hoisted(() => ({ health: false, sample: false }));

Element.prototype.scrollIntoView = () => {};

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { health: state.health };
        },
        get isLoading() {
            return false;
        },
        isSample: () => state.sample,
    },
}));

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

const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a step, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

describe('health guide', () => {
    beforeEach(() => {
        state.health = false;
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

        it('explains the stress score from the heartbeats, in the first step', () => {
            render(Page);
            expect(prose('health-rhythms')).toContain(
                "Stress is the one signal that isn't measured."
            );
            expect(prose('health-rhythms')).toContain('with a formula of its own');
            expect(document.getElementById('health-stress')).toBeNull();
        });

        it('quotes no figure from an export it has not seen, only places for them', () => {
            render(Page);
            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(prose('health-days')).toContain(
                'The highest heart rate of the export is on one of those days:'
            );
            expect(prose('health-days')).not.toContain('half of the readings');
            expect(queries.getHealthSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.health = true;
            vi.mocked(queries.getHealthSummary).mockResolvedValue({
                signals: [
                    { metric: 'heart_rate', readings: 4, median: 61, everySeconds: 120 },
                    { metric: 'stress', readings: 4, median: 30, everySeconds: 180 },
                ],
                days: 2,
                spanDays: 3,
                firstDate: '2024-03-01',
                lastDate: '2024-03-03',
            });
            vi.mocked(queries.getHealthDays).mockResolvedValue([
                { date: '2024-03-01', readings: 3 },
                { date: '2024-03-03', readings: 9 },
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
                expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                    'Yours covers 2 days, since'
                )
            );
            expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                'with 8 readings.'
            );
            expect(prose('health-rhythms')).toContain(
                'Each has its own rhythm: here, heart rate every 2 minutes and stress every 3 minutes.'
            );
            // The half hour opens where the day has both signals: 01:05.
            expect(await screen.findByText(/^Half an hour of .*, from 01:05/)).toBeInTheDocument();
            // The importer drops the negative scores, so no share of them is quoted.
            expect(prose('health-rhythms')).not.toContain('of the stress readings');
            expect(prose('health-days')).toContain(
                'Take a whole day of heart rate now, every reading joined to the next, as a curve:'
            );
            expect(prose('health-days')).toContain('2 days here.');
            expect(prose('health-days')).toContain(
                'The highest heart rate of the export is on one of those days: 121 bpm, on'
            );
            expect(queries.getDayReadings).toHaveBeenCalledWith('2024-03-03');
            expect(healthQueries.getHealthSlots).toHaveBeenCalledWith('heart_rate');
        });

        it('opens the day of the highest heart rate on request', async () => {
            render(Page);
            await fireEvent.click(await screen.findByRole('button', { name: 'Show that day' }));
            await waitFor(() =>
                expect(queries.getDayReadings).toHaveBeenLastCalledWith('2024-03-01')
            );
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            render(Page);
            await waitFor(() =>
                expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                    'The sample, an invented watch, covers 2 days'
                )
            );
        });
    });
});
