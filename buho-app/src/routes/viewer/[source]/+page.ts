import { error } from '@sveltejs/kit';
import { VIEWERS, viewerOf } from '#lib/viewer/viewers.ts';
import type { EntryGenerator, PageLoad } from './$types';

/** Content, not a session: rendered on the server. See `/+page.ts`. */
export const ssr = true;

/** Listed rather than crawled, like `/sources/[source]`. */
export const entries: EntryGenerator = () => VIEWERS.map((viewer) => ({ source: viewer.id }));

export const load: PageLoad = ({ params }) => {
    const viewer = viewerOf(params.source);
    if (!viewer) error(404, `Buho has no viewer page for "${params.source}".`);
    return { viewer };
};
