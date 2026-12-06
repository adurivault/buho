import { render, screen, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ReplayPage from './+page.svelte';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

vi.mock('$app/state', () => ({
    page: { url: new URL('http://localhost/replay'), route: { id: '/replay' } },
}));

const getReplayEvents = vi.hoisted(() => vi.fn(async () => ({ numRows: 0, ms: [], kind: [] })));
vi.mock('#lib/data/queries/replayQueries.ts', () => ({ getReplayEvents }));

const getDayRaceSegments = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/queries/positionsQueries.ts', () => ({
    getDayRaceSegments,
    getDays: vi.fn(async () => []),
}));

describe('replay page', () => {
    afterEach(() => {
        dataStore.reset();
        vi.clearAllMocks();
    });

    test('welcomes with the drop zone and the demo when nothing is loaded', () => {
        render(ReplayPage);

        expect(screen.getByRole('heading', { name: 'Routes by time of day' })).toBeInTheDocument();
        expect(screen.getByText('Drop any export here')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Load demo data' })).toBeInTheDocument();
        expect(screen.getAllByAltText('Replay, drawn from demo data')).toHaveLength(2);
        // Positions are what it cannot do without: the welcome says so.
        expect(screen.getByRole('link', { name: 'location history' })).toHaveAttribute(
            'href',
            '/positions/explore'
        );
        // On a phone the header carries the group's pages as tabs.
        expect(screen.getByRole('link', { name: 'Replay' })).toHaveAttribute(
            'aria-current',
            'page'
        );
        expect(screen.getByRole('link', { name: 'Calendar' })).not.toHaveAttribute('aria-current');
        expect(screen.queryByRole('navigation', { name: 'Year' })).not.toBeInTheDocument();
    });

    test('asks for positions before it can place anything', async () => {
        dataStore.loadUserData('messages');
        render(ReplayPage);

        expect(await screen.findByRole('button', { name: 'Add positions' })).toBeInTheDocument();
        // No year to pick: every event is read, for when positions come.
        expect(screen.queryByRole('navigation', { name: 'Year' })).not.toBeInTheDocument();
        await waitFor(() =>
            expect(getReplayEvents).toHaveBeenCalledWith(
                expect.objectContaining({ messages: true })
            )
        );
        expect(getDayRaceSegments).not.toHaveBeenCalled();
    });
});
