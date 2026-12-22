import { render, screen, waitFor, within } from '@testing-library/svelte';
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

vi.mock('#lib/components/visualizations/ConstellationChart.svelte', () => ({ default: () => {} }));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));
vi.mock('#lib/visualizations/d3/weekHour.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/visualizations/d3/weekHour.ts')>()),
    weekHourChart: () => document.createElement('div'),
}));

vi.mock('#lib/data/queries/stepsGuideQueries.ts', () => ({
    getStepsSummary: vi.fn(),
    getStepDays: vi.fn(),
    getStepPoints: vi.fn().mockResolvedValue([]),
    getDayPackets: vi.fn(),
    getCadenceBands: vi.fn(),
    getStepWeekHours: vi.fn(),
}));

import * as queries from '#lib/data/queries/stepsGuideQueries.ts';
import type { StepsSummary } from '#lib/data/queries/stepsGuideQueries.ts';

const STEP_TITLES = ['Two counters, not steps', 'From one day to years'];

const SUMMARY: StepsSummary = {
    packets: 4,
    steps: 5650,
    runningSteps: 4620,
    activeSeconds: 7200,
    distanceMeters: 4630,
    firstDate: '2024-03-01',
    lastDate: '2024-03-03',
    movingSpanSeconds: 900,
    restingSpanSeconds: 7200,
};

useGuidePage();

describe('steps guide', () => {
    describe('before any export is loaded', () => {
        it('reads as an article: a title, then every step in order', () => {
            render(Page);
            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'How a Garmin watch counts your steps',
                })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('shows the two counters, and what a count is', () => {
            render(Page);
            const listing = screen.getByRole('group', {
                name: 'Half an hour of a monitoring file, decoded',
            });
            expect(listing).toHaveTextContent(/07:30\s+running\s+cycles\s+2310/);
            expect(listing.textContent).not.toMatch(/[{}"]/);
            expect(within(listing).getByText(/running$/)).toBeInTheDocument();
            expect(screen.getByText(/two steps each/)).toBeInTheDocument();
            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
            expect(queries.getStepsSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('steps', { garmin: 4 });
            vi.mocked(queries.getStepsSummary).mockResolvedValue(SUMMARY);
            vi.mocked(queries.getStepDays).mockResolvedValue([
                { date: '2024-03-01', value: 5600 },
                { date: '2024-03-03', value: 50 },
            ]);
            vi.mocked(queries.getDayPackets).mockResolvedValue([
                { start: 420, end: 450, steps: 4800, runningSteps: 4620, activeSeconds: 1800 },
            ]);
            vi.mocked(queries.getCadenceBands).mockResolvedValue([
                { band: 4, steps: 4800, runningSteps: 4620 },
            ]);
            vi.mocked(queries.getStepWeekHours).mockResolvedValue([
                { dow: 6, hour: 11, value: 4800 },
                { dow: 1, hour: 8, value: 850 },
            ]);
        });

        it('says once how often the watch writes when it is the same moving or not', async () => {
            vi.mocked(queries.getStepsSummary).mockResolvedValue({
                ...SUMMARY,
                restingSpanSeconds: 900,
            });
            render(Page);
            await waitFor(() =>
                expect(prose('steps-file')).toContain('about every 15 minutes, moving or not.')
            );
        });

        it('opens a full day and lays its windows on a line', async () => {
            render(Page);
            expect(
                await screen.findByRole('slider', { name: /Every window of/ })
            ).toBeInTheDocument();
            expect(queries.getDayPackets).toHaveBeenCalledWith('2024-03-01');
        });

        it('puts the export’s own figures inside the sentences, in colour', async () => {
            render(Page);
            await waitFor(() => expect(coverage()).toMatch(/covers .+ steps over 2 days, between/));
            expect(prose('steps-file')).toContain(
                '4 times here, about every 15 minutes while you moved, every 2 hours at rest'
            );
            expect(prose('steps-file')).toContain('of the steps here,');
            expect(prose('steps-days')).toContain('steps on the day shown, in');
            expect(prose('steps-days')).toContain('on Saturdays around 11:00');
            expect(prose('steps-days')).toContain('half of the days here are over');
            expect(prose('steps-days')).toContain(
                'Of the 3 days from the first to the last, 1 has no step'
            );
        });

        it('names the other export when there is one beside the watch', async () => {
            loadRows('steps', { garmin: 4, 'apple-health': 9 });
            render(Page);
            expect(
                await screen.findByText(/Steps from Apple Health are loaded too/)
            ).toBeInTheDocument();
        });
    });
});
