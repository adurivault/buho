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
import AppleHealthGuide from './AppleHealthGuide.svelte';
import FitbitGuide from './FitbitGuide.svelte';
import Page from './GarminGuide.svelte';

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
    getDayPackets: vi.fn(),
    getCadenceBands: vi.fn(),
    getStepWeekHours: vi.fn(),
    getGaitSummary: vi.fn(),
    getWalkingSpeeds: vi.fn(),
    SPEED_BIN_KMH: 0.5,
}));

import { formatKm } from '#lib/utils/format.ts';
import * as queries from '#lib/data/queries/stepsGuideQueries.ts';
import type { StepsSummary } from '#lib/data/queries/stepsGuideQueries.ts';

const STEP_TITLES = ['Two counters, not steps', 'What the counts add up to'];

const SUMMARY: StepsSummary = {
    packets: 4,
    steps: 5650,
    runningSteps: 4620,
    activeSeconds: 7200,
    distanceMeters: 4630,
    firstDate: '2024-03-01',
    lastDate: '2024-03-03',
    spanSeconds: 900,
    movingSpanSeconds: 900,
    restingSpanSeconds: 7200,
};

useGuidePage();

describe('the Garmin guide', () => {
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
            expect(queries.getDayPackets).toHaveBeenCalledWith('garmin', '2024-03-01');
        });

        it('puts the export’s own figures inside the sentences, in colour', async () => {
            render(Page);
            await waitFor(() => expect(coverage()).toMatch(/covers .+ steps over 2 days, between/));
            expect(prose('steps-file')).toContain(
                '4 times here, about every 15 minutes while you moved, every 2 hours at rest'
            );
            expect(prose('steps-file')).toContain('of the steps here,');
            expect(prose('steps-file')).toContain(`rather than measured: ${formatKm(4.63)} here,`);
            expect(prose('steps-days')).toContain('steps on the day shown, in');
            expect(prose('steps-days')).toContain('on Saturdays around 11:00');
            expect(prose('steps-days')).toContain('half of the days here are over');
            expect(prose('steps-days')).toContain(
                'or one it never synced: 1 of the 3 days from the first to the last.'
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

describe('the Apple Health guide', () => {
    it('reads as an article, and shows a record as the file spells it', () => {
        render(AppleHealthGuide);
        expect(
            screen.getByRole('heading', { level: 1, name: 'Inside an Apple Health export' })
        ).toBeInTheDocument();
        expect(
            screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
        ).toEqual(['A million lines', 'How you walk', 'What the counts add up to']);
        expect(
            screen.getByRole('group', { name: 'A step record of export.xml' })
        ).toHaveTextContent('type="HKQuantityTypeIdentifierStepCount"');
        expect(figures()).toHaveLength(0);
        expect(placeholders().length).toBeGreaterThan(0);
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('steps', { 'apple-health': 40 });
            vi.mocked(queries.getStepsSummary).mockResolvedValue({
                ...SUMMARY,
                packets: 40,
                runningSteps: 0,
                spanSeconds: 420,
                movingSpanSeconds: null,
                restingSpanSeconds: null,
            });
            vi.mocked(queries.getStepDays).mockResolvedValue([{ date: '2024-03-01', value: 5650 }]);
            vi.mocked(queries.getDayPackets).mockResolvedValue([
                { start: 420, end: 428, steps: 800, runningSteps: 0, activeSeconds: 0 },
            ]);
            vi.mocked(queries.getStepWeekHours).mockResolvedValue([
                { dow: 1, hour: 8, value: 850 },
            ]);
            vi.mocked(queries.getGaitSummary).mockResolvedValue({
                walking_speed: { readings: 30, median: 5 },
                step_length: { readings: 30, median: 70.6 },
                double_support: { readings: 25, median: 26.4 },
            });
            vi.mocked(queries.getWalkingSpeeds).mockResolvedValue([
                { from: 4.5, readings: 10 },
                { from: 5, readings: 20 },
            ]);
        });

        it('reads the phone’s windows and its walks', async () => {
            render(AppleHealthGuide);
            await waitFor(() =>
                expect(prose('steps-file')).toContain(
                    '40 windows here, half of them under 7 minutes.'
                )
            );
            expect(queries.getStepsSummary).toHaveBeenCalledWith('apple-health', undefined);
            expect(prose('steps-file')).toContain(`the same window, ${formatKm(4.63)} in all.`);
            expect(prose('steps-gait')).toContain(
                'It was, 30 times here, half of them under 5 km/h.'
            );
            expect(prose('steps-gait')).toContain('A step of yours is about 71 cm long.');
            expect(prose('steps-gait')).toContain('26% for you');
            const walks = await screen.findByRole('list', { name: 'Walks by speed' });
            expect(within(walks).getAllByRole('listitem')).toHaveLength(2);
        });

        it('draws its windows in ink, with no word of running', async () => {
            render(AppleHealthGuide);
            await screen.findByRole('slider', { name: /Every window of/ });
            expect(screen.queryByText(/Dark bars hold running steps/)).toBeNull();
        });

        it('says nothing of the walks to a phone that measured none', async () => {
            vi.mocked(queries.getGaitSummary).mockResolvedValue({});
            vi.mocked(queries.getWalkingSpeeds).mockResolvedValue([]);
            render(AppleHealthGuide);
            expect(
                await screen.findByText('This phone never measured a walk.')
            ).toBeInTheDocument();
            expect(prose('steps-gait')).not.toContain('for you');
        });
    });
});

describe('the Fitbit guide', () => {
    it('reads as its own article before any export', () => {
        render(FitbitGuide);
        expect(
            screen.getByRole('heading', { level: 1, name: 'Step counts in a Fitbit export' })
        ).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'One minute of a steps file' })).toHaveTextContent(
            '03/01/24 07:11:00'
        );
        expect(figures()).toHaveLength(0);
        expect(screen.queryByRole('button', { name: 'Draw it with the sample' })).toBeNull();
    });

    it('counts the minutes with a step', async () => {
        loadRows('steps', { fitbit: 40 });
        vi.mocked(queries.getStepsSummary).mockResolvedValue({ ...SUMMARY, packets: 40 });
        vi.mocked(queries.getStepDays).mockResolvedValue([{ date: '2024-03-01', value: 5650 }]);
        vi.mocked(queries.getDayPackets).mockResolvedValue([]);
        vi.mocked(queries.getStepWeekHours).mockResolvedValue([]);
        render(FitbitGuide);
        await waitFor(() =>
            expect(prose('steps-file')).toContain('The minutes with at least one step are 40 here.')
        );
        expect(queries.getStepsSummary).toHaveBeenCalledWith('fitbit', undefined);
        expect(queries.getDayPackets).toHaveBeenCalledWith('fitbit', '2024-03-01');
    });
});
