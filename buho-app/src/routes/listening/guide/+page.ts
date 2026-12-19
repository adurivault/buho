import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { getPlaysBySource } from '#lib/data/queries/listeningGuideQueries.ts';
import { mainSource } from '#lib/guideSources.ts';
import { LISTENING_SOURCES } from '#lib/visualizations/listeningGuide.ts';

/**
 * The way into the listening guides, one per service: the one for the service
 * with the most plays loaded, or Spotify's before any are.
 *
 * Rendered on the server like the guides themselves, where nothing is loaded:
 * prerendered, this address is a redirect to the Spotify guide. In the tab,
 * after an import, the sidebar's Guide opens the guide that reads it.
 */
export const ssr = true;

export async function load() {
    const counts =
        typeof window !== 'undefined' && dataStore.loaded.listening ? await getPlaysBySource() : [];
    const source = mainSource(LISTENING_SOURCES, counts);
    redirect(307, resolve('/listening/guide/[source]', { source }));
}
