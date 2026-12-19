import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    networks: [] as Array<{ network: string; messages: number }>,
}));

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get messagesSummary() {
            return state.networks;
        },
    },
}));

import { load } from './+page';

/** Where the address sends the reader. */
function target(): string | null {
    try {
        load();
    } catch (thrown) {
        if (isRedirect(thrown)) return thrown.location;
        throw thrown;
    }
    return null;
}

describe('the way into the messages guides', () => {
    it('opens WhatsApp’s guide before any messages are loaded', () => {
        state.networks = [];
        expect(target()).toBe('/messages/guide/whatsapp');
    });

    it('opens the guide of the service with the most messages loaded', () => {
        state.networks = [
            { network: 'whatsapp', messages: 10 },
            { network: 'messenger', messages: 900 },
        ];
        expect(target()).toBe('/messages/guide/messenger');
    });
});
