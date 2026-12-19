import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { getSegmentsBySource } from '#lib/data/queries/positionsGuideQueries.ts';
import { mainSource } from '#lib/guideSources.ts';
import { POSITIONS_SOURCES } from '#lib/visualizations/positionsGuide.ts';

/**
 * The way into the positions guides, one per source: the one for the source
 * with the most rows loaded, or Google Timeline's before any are.
 *
 * Rendered on the server like the guides themselves, where nothing is loaded:
 * prerendered, this address is a redirect to the Timeline guide. In the tab,
 * after an import, the sidebar's Guide opens the guide that reads it.
 */
export const ssr = true;

export async function load() {
    const counts =
        typeof window !== 'undefined' && dataStore.loaded.positions
            ? await getSegmentsBySource()
            : [];
    const source = mainSource(POSITIONS_SOURCES, counts);
    redirect(307, resolve('/positions/guide/[source]', { source }));
}
