import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    listening: false,
    counts: [] as Array<{ source: string; rows: number }>,
}));

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { listening: state.listening };
        },
    },
}));
vi.mock('#lib/data/queries/listeningGuideQueries.ts', () => ({
    getPlaysBySource: vi.fn(async () => state.counts),
}));

import { load } from './+page';

/** Where the address sends the reader. */
async function target(): Promise<string | null> {
    try {
        await load();
    } catch (thrown) {
        if (isRedirect(thrown)) return thrown.location;
        throw thrown;
    }
    return null;
}

describe('the way into the listening guides', () => {
    it('opens Spotify’s guide before any plays are loaded', async () => {
        state.listening = false;
        expect(await target()).toBe('/listening/guide/spotify');
    });

    it('opens the guide of the service with the most plays loaded', async () => {
        state.listening = true;
        state.counts = [
            { source: 'spotify', rows: 10 },
            { source: 'deezer', rows: 900 },
        ];
        expect(await target()).toBe('/listening/guide/deezer');
    });
});
