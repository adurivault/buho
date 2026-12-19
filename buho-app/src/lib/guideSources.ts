/**
 * The guides written one per source: a module fed by several services has a
 * guide for each, since each export is built differently. The messages guides
 * keep their own list (`visualizations/messagesGuide.ts`), counted by network.
 */

/** A service with a guide of its own. */
export interface GuideSource<Id extends string = string> {
    id: Id;
    label: string;
    /** The guide's title, the one a search result shows. */
    title: string;
    /** The tab's title. */
    seoTitle: string;
    description: string;
    /** What the article is about, for its structured data. */
    about: string;
}

/** Rows loaded per source, as a module's table counts them. */
export interface SourceCount {
    source: string;
    rows: number;
}

export const isSourceOf = <Id extends string>(
    sources: readonly GuideSource<Id>[],
    id: string
): id is Id => sources.some((source) => source.id === id);

export const sourceOf = <Id extends string>(sources: readonly GuideSource<Id>[], id: Id) =>
    sources.find((source) => source.id === id)!;

/**
 * The guide to open on: the source with the most rows loaded, or the first
 * listed before there are any.
 */
export function mainSource<Id extends string>(
    sources: readonly GuideSource<Id>[],
    counts: SourceCount[]
): Id {
    let best = sources[0].id;
    let most = 0;
    for (const count of counts) {
        if (isSourceOf(sources, count.source) && count.rows > most) {
            best = count.source;
            most = count.rows;
        }
    }
    return best;
}
