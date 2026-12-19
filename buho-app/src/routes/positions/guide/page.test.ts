import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    positions: false,
    counts: [] as Array<{ source: string; rows: number }>,
}));

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { positions: state.positions };
        },
    },
}));
vi.mock('#lib/data/queries/positionsGuideQueries.ts', () => ({
    getSegmentsBySource: vi.fn(async () => state.counts),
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

describe('the way into the positions guides', () => {
    it('opens Timeline’s guide before any positions are loaded', async () => {
        state.positions = false;
        expect(await target()).toBe('/positions/guide/google-timeline');
    });

    it('opens the guide of the source with the most rows loaded', async () => {
        state.positions = true;
        state.counts = [
            { source: 'google-timeline', rows: 10 },
            { source: 'strava', rows: 900 },
        ];
        expect(await target()).toBe('/positions/guide/strava');
    });
});
