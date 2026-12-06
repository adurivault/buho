import { render, screen, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, test, vi } from 'vitest';
import MappedPage from './+page.svelte';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

vi.mock('$app/state', () => ({
    page: { url: new URL('http://localhost/spotify-mapped'), route: { id: '/spotify-mapped' } },
}));

const getMappedPlays = vi.hoisted(() =>
    vi.fn(async () => ({ numRows: 0, ms: [], artist: [], track: [] }))
);
vi.mock('#lib/data/queries/mappedQueries.ts', () => ({ getMappedPlays }));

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
        // It needs both exports, and names them.
        expect(screen.getByRole('link', { name: 'listening history' })).toHaveAttribute(
            'href',
            '/listening/explore'
        );
        expect(screen.getByRole('link', { name: 'location history' })).toHaveAttribute(
            'href',
            '/positions/explore'
        );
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
        await waitFor(() => expect(getMappedPlays).toHaveBeenCalled());
        expect(getDayRaceSegments).not.toHaveBeenCalled();
    });

    test('asks for listening when only positions are loaded', async () => {
        dataStore.loadUserData('positions');
        render(MappedPage);

        expect(await screen.findByRole('button', { name: 'Add listening' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add positions' })).not.toBeInTheDocument();
        expect(getMappedPlays).not.toHaveBeenCalled();
    });
});
