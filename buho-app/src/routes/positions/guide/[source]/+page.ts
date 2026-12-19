import { error } from '@sveltejs/kit';
import { isSourceOf } from '#lib/guideSources.ts';
import { POSITIONS_SOURCES } from '#lib/visualizations/positionsGuide.ts';
import type { EntryGenerator, PageLoad } from './$types';

/**
 * Rendered on the server, like `/` and `/sources`: one guide per source.
 *
 * The guide's charts draw an export that only exists in the tab, but its prose
 * explains what the source's export holds and how to read it, which is worth
 * finding before you have one. Prerendered with nothing loaded, each page is
 * that prose; the charts join it once an export is dropped.
 */
export const ssr = true;

export const entries: EntryGenerator = () => POSITIONS_SOURCES.map(({ id }) => ({ source: id }));

export const load: PageLoad = ({ params }) => {
    if (!isSourceOf(POSITIONS_SOURCES, params.source)) error(404, 'No guide for this source');
    return { source: params.source };
};
