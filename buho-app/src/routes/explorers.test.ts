import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { Component } from 'svelte';
import type { ModuleId } from '#lib/data/modules.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { explorerFilters } from '#lib/stores/explorerFilters.svelte.ts';
import Activity from './activity/explore/+page.svelte';
import Listening from './listening/explore/+page.svelte';
import Messages from './messages/explore/+page.svelte';
import Photos from './photos/explore/+page.svelte';
import Positions from './positions/explore/+page.svelte';
import Steps from './steps/explore/+page.svelte';
import Watching from './watching/explore/+page.svelte';

const query = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/db/client.ts', async (original) => ({
    ...(await original<typeof import('#lib/data/db/client.ts')>()),
    query,
}));

const PAGES: [ModuleId, Component][] = [
    ['activity', Activity],
    ['listening', Listening],
    ['messages', Messages],
    ['photos', Photos],
    ['positions', Positions],
    ['steps', Steps],
    ['watching', Watching],
];

/** What each Explorer page shows before there is anything to draw. */
describe.each(PAGES)('the %s Explorer', (module, Page) => {
    beforeEach(() => {
        dataStore.reset();
        query.mockReturnValue(new Promise(() => {}));
    });

    afterEach(() => {
        dataStore.reset();
        explorerFilters[module].reset();
        query.mockReset();
    });

    it('offers a way in when nothing is loaded', () => {
        const { container } = render(Page);
        expect(container.querySelector('input[type="file"]')).toBeInTheDocument();
        expect(container.querySelector('.explorer-grid')).toBeNull();
        expect(screen.queryByText(/^Reading your/)).not.toBeInTheDocument();
    });

    it('says it is reading the data, then that it could not', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        dataStore.loaded[module] = true;
        const reading = render(Page);
        expect(screen.getByText(/^Reading your/)).toBeInTheDocument();
        reading.unmount();

        query.mockRejectedValue(new Error('no table'));
        render(Page);
        expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t be read');
        error.mockRestore();
    });

    it('offers to clear the filters once there are some', async () => {
        dataStore.loaded[module] = true;
        render(Page);
        expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
        explorerFilters[module].setFilter('year', '2024');
        expect(
            await screen.findByRole('button', { name: 'Clear all filters' })
        ).toBeInTheDocument();
    });
});
