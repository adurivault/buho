import { error } from '@sveltejs/kit';
import { guidesOf, hasGuide } from '#lib/guide/guides.ts';
import type { EntryGenerator, PageLoad } from './$types';

/**
 * Rendered on the server, like `/` and `/sources`: one guide per source.
 *
 * The guide's charts draw readings that only exist in the tab, but its prose
 * says what the export holds about a heart and its nights, which is worth
 * finding before you have one. Prerendered with nothing loaded, each page is
 * that prose; the charts join it once an export is dropped.
 */
export const ssr = true;

export const entries: EntryGenerator = () => guidesOf('health').map(({ id }) => ({ source: id }));

export const load: PageLoad = ({ params }) => {
    if (!hasGuide('health', params.source)) error(404, 'No guide for this source');
    return { source: params.source };
};
