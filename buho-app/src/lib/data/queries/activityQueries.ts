import { EXPLORER_POINT_SQL, UNSEARCHED_SQL, type ExplorerPoint } from './points';
import { query } from '#lib/data/db/index.ts';
import type { SearchablePoint } from '#lib/explorer/search.ts';
import { siteOf } from '#lib/utils/site.ts';

// ---------------------------------------------------------------------------
// Explorer base points
// ---------------------------------------------------------------------------

/** Human labels for the service slugs, so the pies don't read like table keys. */
export const SERVICE_LABELS: Record<string, string> = {
    youtube: 'YouTube',
    search: 'Search',
    maps: 'Maps',
    'image-search': 'Image search',
    'video-search': 'Video search',
    hotels: 'Hotels',
    flights: 'Flights',
    'google-translate': 'Translate',
    'google-news': 'News',
    'google-lens': 'Lens',
    'google-play-store': 'Play Store',
    'gemini-apps': 'Gemini',
    'ai-mode': 'AI Mode',
};

export const serviceLabel = (slug: string): string =>
    SERVICE_LABELS[slug] ?? slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * Leading words that group nothing. A search starting with an article would
 * otherwise put "la", "le" and "the" among the biggest buckets, which says
 * nothing about what was looked for.
 */
const LEADING_STOPWORDS = new Set([
    'le',
    'la',
    'les',
    'un',
    'une',
    'des',
    'du',
    'de',
    "l'",
    "d'",
    'the',
    'a',
    'an',
    'my',
    'how',
    'what',
]);

/**
 * First meaningful word of a query, for the treemap's grouping level; '' — so
 * the level is skipped rather than shown empty — for anything but a search.
 *
 * A one-word query gets its own word, so that a filter on "google" holds the
 * query "google" along with "google maps". Where no longer query shares the
 * word, the tree drops the level (cf. groupQueriesByWord).
 */
export function queryFirstWord(action: string, label: string): string {
    if (action !== 'searched') return '';
    const words = label.split(/\s+/).filter(Boolean);
    if (words.length === 0) return '';

    const clean = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    for (const word of words) {
        const c = clean(word);
        if (c && !LEADING_STOPWORDS.has(c)) return c;
    }
    return clean(words[0]);
}

export interface ActivityBasePoint extends ExplorerPoint, SearchablePoint {
    actId: number;
    fService: string;
    fAction: string;
    /** "Ad" | "Organic" — 4 k ad rows in a typical export skew every top list. */
    fAd: string;
    /** "Located" | "No location" — only a slice of entries carry coordinates. */
    fLocated: string;
    label: string;
    secondary: string;
    /** Host the entry left Google for; '' when it stayed inside Google. */
    fDomain: string;
    /** The site `fDomain` belongs to (fr.example.org → example.org); '' with it. */
    fSite: string;
    /** Where a route started; '' when the entry isn't an itinerary. */
    fOrigin: string;
    /** First meaningful word of a query; '' when the entry isn't a search. */
    fFirstWord: string;
    /**
     * Google's own link for the entry. Opening it hands Google back a record it
     * produced itself, on an explicit click — the privacy invariant is about user
     * data never reaching Buho or a third party, which this isn't.
     */
    url: string | null;
}

/**
 * Every point of the explorer, whatever the filters: they are applied in the page.
 *
 * Every service lands in the same set on purpose: the whole point of stacking
 * them is seeing a search, a video and a map lookup on one timeline.
 */
export async function getActivityBasePoints(): Promise<ActivityBasePoint[]> {
    const rows = await query<Omit<ActivityBasePoint, 'fSite' | 'fFirstWord'>>(`
        SELECT
            act_id,
            ${EXPLORER_POINT_SQL},
            ${UNSEARCHED_SQL},
            service AS f_service,
            action AS f_action,
            CASE WHEN is_ad THEN 'Ad' ELSE 'Organic' END AS f_ad,
            CASE WHEN lat IS NOT NULL THEN 'Located' ELSE 'No location' END AS f_located,
            COALESCE(label, '') AS label,
            COALESCE(secondary, '') AS secondary,
            COALESCE(domain, '') AS f_domain,
            COALESCE(origin, '') AS f_origin,
            url
        FROM google_activity
        ORDER BY timestamp
    `);
    return rows.map((row) => ({
        ...row,
        fSite: siteOf(row.fDomain),
        fFirstWord: queryFirstWord(row.fAction, row.label),
    }));
}
