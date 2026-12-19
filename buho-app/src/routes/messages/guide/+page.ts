import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { mainGuideSource } from '#lib/visualizations/messagesGuide.ts';

/**
 * The way into the messages guides, one per service: the one for the service
 * whose messages are loaded, or WhatsApp's before any are.
 *
 * Rendered on the server like the guides themselves, where nothing is loaded:
 * prerendered, this address is a redirect to the WhatsApp guide. In the tab,
 * after an import, the sidebar's Guide opens the guide that reads it.
 */
export const ssr = true;

export function load() {
    const source =
        typeof window === 'undefined' ? 'whatsapp' : mainGuideSource(dataStore.messagesSummary);
    redirect(307, resolve('/messages/guide/[source]', { source }));
}
