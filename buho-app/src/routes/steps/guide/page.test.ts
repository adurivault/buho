import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';

const state = vi.hoisted(() => ({ steps: false, sample: false }));

Element.prototype.scrollIntoView = () => {};

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { steps: state.steps };
        },
        get isLoading() {
            return false;
        },
        isSample: () => state.sample,
    },
}));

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
    days: 2,
    spanDays: 3,
    firstDate: '2024-03-01',
    lastDate: '2024-03-02',
    movingSpanSeconds: 900,
    restingSpanSeconds: 7200,
    otherSources: [],
};

const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a step, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

describe('steps guide', () => {
    beforeEach(() => {
        state.steps = false;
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
            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(queries.getStepsSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.steps = true;
            vi.mocked(queries.getStepsSummary).mockResolvedValue(SUMMARY);
            vi.mocked(queries.getStepDays).mockResolvedValue([
                { date: '2024-03-01', steps: 5600 },
                { date: '2024-03-02', steps: 50 },
            ]);
            vi.mocked(queries.getDayPackets).mockResolvedValue([
                { start: 420, end: 450, steps: 4800, runningSteps: 4620, activeSeconds: 1800 },
            ]);
            vi.mocked(queries.getCadenceBands).mockResolvedValue([
                { band: 4, steps: 4800, runningSteps: 4620 },
            ]);
            vi.mocked(queries.getStepWeekHours).mockResolvedValue([
                { dow: 6, hour: 11, steps: 4800 },
                { dow: 1, hour: 8, steps: 850 },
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
            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /covers .+ steps over 2 days, between/
                )
            );
            expect(prose('steps-file')).toContain(
                'writes them down now and then: 4 times here, about every 15 minutes while you moved, every 2 hours at rest.'
            );
            expect(prose('steps-file')).toContain('of the steps here,');
            expect(prose('steps-file')).toContain('hours of movement.');
            expect(prose('steps-days')).toContain('steps on the day shown, in');
            expect(prose('steps-days')).toContain(
                'you take the most steps on Saturdays around 11:00.'
            );
            expect(prose('steps-days')).toContain('half of the days here are over');
            expect(prose('steps-days')).toContain(
                'Of the 3 days from the first to the last, 1 has no step at all.'
            );
        });

        it('reads every figure again through the window picked at the top', async () => {
            render(Page);
            const end = await screen.findByRole('slider', { name: 'End of the period' });
            const summaries = vi.mocked(queries.getStepsSummary).mock.calls.length;
            await fireEvent.keyDown(end, { key: 'ArrowLeft' });

            const range = { startDate: '2024-03-01', endDate: '2024-03-01' };
            await waitFor(() => expect(queries.getStepsSummary).toHaveBeenLastCalledWith(range));
            expect(queries.getStepPoints).toHaveBeenLastCalledWith(range);
            expect(queries.getCadenceBands).toHaveBeenLastCalledWith(range);
            expect(queries.getStepWeekHours).toHaveBeenLastCalledWith(range);
            expect(fold(document.querySelector('.period .live')?.textContent)).toContain(
                'over 1 day,'
            );
            expect(screen.getByText(/over the period picked above/)).toBeInTheDocument();

            await fireEvent.click(screen.getByRole('button', { name: 'Whole export' }));
            await waitFor(() =>
                expect(queries.getStepsSummary).toHaveBeenLastCalledWith(undefined)
            );
            expect(queries.getStepsSummary).toHaveBeenCalledTimes(summaries + 2);
        });

        it('says so when the window holds nothing, not that the export is another one', async () => {
            vi.mocked(queries.getStepDays).mockResolvedValue([
                { date: '2024-03-01', steps: 10 },
                { date: '2024-03-05', steps: 10 },
            ]);
            vi.mocked(queries.getStepsSummary).mockImplementation(async (range) =>
                range ? { ...SUMMARY, steps: 0, packets: 0 } : SUMMARY
            );
            render(Page);
            const start = await screen.findByRole('slider', { name: 'Start of the period' });
            await fireEvent.keyDown(start, { key: 'ArrowRight' });
            const end = screen.getByRole('slider', { name: 'End of the period' });
            await fireEvent.keyDown(end, { key: 'ArrowLeft' });

            expect(
                (await screen.findAllByText('Nothing in the period picked above.')).length
            ).toBeGreaterThan(0);
            expect(screen.queryByText(/None of the steps loaded/)).toBeNull();
            expect(screen.getByRole('button', { name: 'Whole export' })).toBeInTheDocument();
        });

        it('says when the steps come from another export only', async () => {
            vi.mocked(queries.getStepsSummary).mockResolvedValue({
                ...SUMMARY,
                packets: 0,
                steps: 0,
                otherSources: ['apple-health'],
            });
            vi.mocked(queries.getStepDays).mockResolvedValue([]);
            render(Page);
            expect(
                await screen.findByText(/None of the steps loaded come from a Garmin watch/)
            ).toBeInTheDocument();
        });

        it('names the other export when there is one beside the watch', async () => {
            vi.mocked(queries.getStepsSummary).mockResolvedValue({
                ...SUMMARY,
                otherSources: ['apple-health'],
            });
            render(Page);
            expect(
                await screen.findByText(/Steps from Apple Health are loaded too/)
            ).toBeInTheDocument();
        });
    });
});
