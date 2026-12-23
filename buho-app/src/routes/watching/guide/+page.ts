import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { mainGuide } from '#lib/guide/guides.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

/**
 * The way into the watching guides, one per source: the one for the source with
 * the most viewings loaded, or Netflix's before any are.
 *
 * Rendered on the server like the guides themselves, where nothing is loaded:
 * prerendered, this address is a redirect to the Netflix guide. In the tab,
 * after an import, the sidebar's Guide opens the guide that reads it.
 */
export const ssr = true;

export function load() {
    const source = mainGuide('watching', dataStore.rowsBySource('watching'));
    redirect(307, resolve('/watching/guide/[source]', { source }));
}
