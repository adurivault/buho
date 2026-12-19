import { error } from '@sveltejs/kit';
import { isSourceOf } from '#lib/guideSources.ts';
import { LISTENING_SOURCES } from '#lib/visualizations/listeningGuide.ts';
import type { EntryGenerator, PageLoad } from './$types';

/**
 * Rendered on the server, like `/` and `/sources`: one guide per service.
 *
 * The guide's charts draw an export that only exists in the tab, but its prose
 * explains what the service's export holds and how to read it, which is worth
 * finding before you have one. Prerendered with nothing loaded, each page is
 * that prose; the charts join it once an export is dropped.
 */
export const ssr = true;

export const entries: EntryGenerator = () => LISTENING_SOURCES.map(({ id }) => ({ source: id }));

export const load: PageLoad = ({ params }) => {
    if (!isSourceOf(LISTENING_SOURCES, params.source)) error(404, 'No guide for this service');
    return { source: params.source };
};
