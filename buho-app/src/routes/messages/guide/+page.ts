import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { mainGuide } from '#lib/guide/guides.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

/**
 * The way into the messages guides, one per source: the one for the source with
 * the most messages loaded, or WhatsApp's before any are.
 *
 * Rendered on the server like the guides themselves, where nothing is loaded:
 * prerendered, this address is a redirect to the WhatsApp guide. In the tab,
 * after an import, the sidebar's Guide opens the guide that reads it.
 */
export const ssr = true;

export function load() {
    const source = mainGuide('messages', dataStore.rowsBySource('messages'));
    redirect(307, resolve('/messages/guide/[source]', { source }));
}
