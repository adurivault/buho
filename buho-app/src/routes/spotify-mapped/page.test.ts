import { render, screen, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, test, vi } from 'vitest';
import MappedPage from './+page.svelte';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

vi.mock('$app/state', () => ({
    page: { url: new URL('http://localhost/spotify-mapped'), route: { id: '/spotify-mapped' } },
}));

const getMappedSources = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('#lib/data/queries/mappedQueries.ts', () => ({ getMappedSources }));

const getDayRaceSegments = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/queries/positionsQueries.ts', () => ({
    getDayRaceSegments,
    getDays: vi.fn(async () => []),
}));

describe('Spotify Mapped page', () => {
    afterEach(() => {
        dataStore.reset();
        vi.clearAllMocks();
    });

    test('welcomes with the demo when nothing is loaded', () => {
        render(MappedPage);

        expect(screen.getByRole('heading', { name: 'Plays on the map' })).toBeInTheDocument();
        expect(screen.getByText('Drop your exports here')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Load demo data' })).toBeInTheDocument();
        expect(screen.getAllByAltText('Spotify Mapped, drawn from demo data')).toHaveLength(2);
        // It needs positions, and something to place on them, and names each.
        expect(screen.getByRole('link', { name: 'location history' })).toHaveAttribute(
            'href',
            '/positions/explore'
        );
        for (const [name, href] of [
            ['listening', '/listening/explore'],
            ['messages', '/messages/explore'],
            ['Google activity', '/activity/explore'],
        ]) {
            expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
        }
        expect(screen.getByRole('link', { name: 'Spotify Mapped' })).toHaveAttribute(
            'aria-current',
            'page'
        );
        expect(screen.getByRole('link', { name: 'Replay' })).not.toHaveAttribute('aria-current');
    });

    test('asks for positions to place the plays', async () => {
        dataStore.loadUserData('listening');
        render(MappedPage);

        expect(await screen.findByRole('button', { name: 'Add positions' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add listening' })).not.toBeInTheDocument();
        await waitFor(() => expect(getMappedSources).toHaveBeenCalled());
        expect(getMappedSources.mock.calls[0]).toEqual([
            expect.objectContaining({ listening: true, messages: false, activity: false }),
        ]);
        expect(getDayRaceSegments).not.toHaveBeenCalled();
    });

    test('takes messages alone, without asking for listening', async () => {
        dataStore.loadUserData('messages');
        render(MappedPage);

        expect(await screen.findByRole('button', { name: 'Add positions' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add listening' })).not.toBeInTheDocument();
        await waitFor(() => expect(getMappedSources).toHaveBeenCalled());
    });

    test('asks for something to place when only positions are loaded', async () => {
        dataStore.loadUserData('positions');
        render(MappedPage);

        expect(await screen.findByRole('button', { name: 'Add listening' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Add messages' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Add Google activity' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add positions' })).not.toBeInTheDocument();
        expect(getMappedSources).not.toHaveBeenCalled();
    });
});
