import { render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepBasePoint } from '#lib/data/queries/stepsQueries.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import Page from './+page.svelte';

vi.mock('#lib/data/queries/stepsQueries.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/data/queries/stepsQueries.ts')>()),
    getStepBasePoints: vi.fn(),
}));

import { getStepBasePoints } from '#lib/data/queries/stepsQueries.ts';

/** A phone's packet: steps and a window, and nothing about the movement in it. */
const packet = (over: Partial<StepBasePoint> = {}): StepBasePoint => ({
    x: Date.UTC(2024, 4, 1),
    y: 10,
    at: '2024-05-01 10:10:00',
    matched: true,
    dow: '3',
    year: '2024',
    stepId: 1,
    fCadence: 'Unknown',
    fIntensity: 'Unknown',
    startedAt: '2024-05-01 10:00:00',
    steps: 1000,
    activeMins: 0,
    spanMins: 10,
    distanceMeters: 700,
    cadenceSpm: null,
    walkSteps: 1000,
    walkActiveMins: 0,
    walkCadenceSpm: null,
    runSteps: 0,
    runActiveMins: 0,
    runCadenceSpm: null,
    walkingSpeed: null,
    stepLength: null,
    ...over,
});
const gait = { walkingSpeed: 4.8, stepLength: 72 };
const cadence = { activeMins: 9, walkActiveMins: 9, cadenceSpm: 111, walkCadenceSpm: 111 };

/** The distributions on the page, once the points are in. */
async function panelsOver(points: StepBasePoint[]) {
    vi.mocked(getStepBasePoints).mockResolvedValue(points);
    render(Page);
    const panels = await screen.findAllByRole('region', { name: /distribution$/ });
    return panels.map((panel) => panel.getAttribute('aria-label'));
}

const hasBreakdown = (title: string) => screen.queryByText(title) !== null;

beforeEach(() => {
    dataStore.loaded.steps = true;
});
afterEach(() => {
    dataStore.loaded.steps = false;
});

describe('the steps explorer’s panel', () => {
    it('draws the cadence of a watch, and keeps the phone’s gait along the bottom', async () => {
        const panels = await panelsOver([packet(cadence), packet({ stepId: 2, ...gait })]);

        expect(panels).toEqual(['Cadence distribution']);
        expect(hasBreakdown('Walking speed')).toBe(true);
        expect(hasBreakdown('Step length')).toBe(true);
        expect(screen.getByText('Active time')).toBeInTheDocument();
    });

    it('draws walking speed and step length when nothing timed the movement', async () => {
        const panels = await panelsOver([packet(gait), packet({ stepId: 2 })]);

        expect(panels).toEqual(['Walking speed distribution', 'Step length distribution']);
        // A panel stands in for the small chart, and there are no minutes to weigh by.
        expect(hasBreakdown('Walking speed')).toBe(false);
        expect(hasBreakdown('Step length')).toBe(false);
        expect(screen.queryByText('Active time')).toBeNull();
    });
});
