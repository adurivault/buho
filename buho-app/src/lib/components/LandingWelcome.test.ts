import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import LandingWelcome from './LandingWelcome.svelte';
import { loadDemo } from '#lib/demo/load.ts';
import { moduleById } from '#lib/data/modules.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

const nav = vi.hoisted(() => ({
    url: new URL('http://localhost/steps/guide'),
    route: '/steps/guide',
}));

vi.mock('$app/state', () => ({
    page: {
        get url() {
            return nav.url;
        },
        get route() {
            return { id: nav.route };
        },
    },
}));

/** Opens the page at `path`, the route `route` (`/listening/guide/[source]`). */
function at(path: string, route: string) {
    nav.url = new URL(`http://localhost${path}`);
    nav.route = route;
}

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

// The sample itself is the demo's business: here it only has to arrive.
vi.mock('#lib/demo/load.ts', () => ({ loadDemo: vi.fn(async () => {}) }));

beforeEach(() => {
    dataStore.reset();
    at('/steps/guide', '/steps/guide');
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('LandingWelcome', () => {
    it('opens the module’s guide on what the module is, while it holds nothing', () => {
        render(LandingWelcome, { props: { module: moduleById('steps') } });

        expect(screen.getByRole('heading', { name: 'Step counts' })).toBeInTheDocument();
        expect(screen.getByText('Steps per day and per hour.')).toBeInTheDocument();
        expect(screen.getByText('At what time of day do you walk the most?')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Load demo data' })).toBeInTheDocument();
    });

    it('opens a service’s guide on it too, under the module’s address', () => {
        at('/listening/guide/deezer', '/listening/guide/[source]');
        render(LandingWelcome, { props: { module: moduleById('listening') } });

        expect(screen.getByRole('heading', { name: 'Listening history' })).toBeInTheDocument();
    });

    it('stays off the module’s other pages: the Explorer shows its own', () => {
        at('/steps/explore', '/steps/explore');
        render(LandingWelcome, { props: { module: moduleById('steps') } });

        expect(screen.queryByRole('heading', { name: 'Step counts' })).toBeNull();
    });

    it('gives the page over to the guide once the module holds data', () => {
        dataStore.loadUserData('steps');
        render(LandingWelcome, { props: { module: moduleById('steps') } });

        expect(screen.queryByRole('heading', { name: 'Step counts' })).toBeNull();
    });

    it('opens the guide that reads the sample, from another service’s guide', async () => {
        at('/listening/guide/deezer', '/listening/guide/[source]');
        render(LandingWelcome, { props: { module: moduleById('listening') } });

        await fireEvent.click(screen.getByRole('button', { name: 'Load demo data' }));
        await waitFor(() => expect(goto).toHaveBeenCalledWith('/listening/guide'));
        expect(loadDemo).toHaveBeenCalledWith('listening');
    });

    it('stays where it is when the sample fills the guide already open', async () => {
        render(LandingWelcome, { props: { module: moduleById('steps') } });

        await fireEvent.click(screen.getByRole('button', { name: 'Load demo data' }));
        await waitFor(() => expect(loadDemo).toHaveBeenCalledWith('steps'));
        expect(goto).not.toHaveBeenCalled();
    });
});
