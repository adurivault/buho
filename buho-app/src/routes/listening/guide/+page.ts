import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { mainGuide } from '#lib/guide/guides.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

/**
 * The way into the listening guides, one per source: the one for the source with
 * the most plays loaded, or Spotify's before any are.
 *
 * Rendered on the server like the guides themselves, where nothing is loaded:
 * prerendered, this address is a redirect to the Spotify guide. In the tab,
 * after an import, the sidebar's Guide opens the guide that reads it.
 */
export const ssr = true;

export function load() {
    const source = mainGuide('listening', dataStore.rowsBySource('listening'));
    redirect(307, resolve('/listening/guide/[source]', { source }));
}
