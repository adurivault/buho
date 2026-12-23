import { localDate, localTimestamp } from '#lib/utils/dates.ts';
import type { ActivityRow, RawMyActivityEntry } from '#lib/types/googleActivity.ts';
import { forEachJsonItem } from '#lib/data/formats/jsonItems.ts';
import { chunksOf, type ImportEntry, type SourceParser, type ParsedRows } from '../types';

/**
 * Local wall-clock rendering, "YYYY-MM-DD HH:MM:SS".
 *
 * Takeout timestamps are plain UTC instants with no offset attached, unlike the
 * Timeline export — so unlike `sources/googleTimeline/parse`, there is nothing here to
 * reconstruct the offset that was in force at the time. The browser's current
 * zone is the best available stand-in, and it is the right one for the common
 * case of reading your own export at home.
 */
function wallClock(iso: string): { timestamp: string; date: string } | null {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return { timestamp: localTimestamp(d), date: localDate(d) };
}

/** Takeout names the services in the account's language, so any alphabet's letters are kept. */
function slug(value: string): string {
    return value
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
}

/**
 * A service's name in the account's language → the slug its English name gives.
 * Only names reported from real exports; the others keep a slug of their own, but for
 * web search, which `nameWebSearch` finds by its links.
 */
const SERVICE_NAMES: Readonly<Record<string, string>> = {
    // French
    recherche: 'search',
    "recherche d'images": 'image-search',
    'recherche de vidéos': 'video-search',
    hôtels: 'hotels',
    vols: 'flights',
    'applications gemini': 'gemini-apps',
    'mode ia': 'ai-mode',
    // German
    'google suche': 'search',
    // Japanese
    検索: 'search',
};

function serviceOf(name: string): string {
    // French names come with no-break spaces, and either apostrophe.
    const key = name.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').replace(/’/g, "'").trim();
    return SERVICE_NAMES[key] ?? (slug(name) || 'unknown');
}

/**
 * Verb prefixes Takeout writes in English, mapped to a stable action. Google's
 * wording is per-service, so anything unrecognised is kept as `other` with the
 * title intact rather than guessed at.
 *
 * Order matters only where one prefix starts another; none currently does.
 */
const VERB_PREFIXES: ReadonlyArray<readonly [string, string]> = [
    ['Searched for ', 'searched'],
    ['Searched with ', 'searched'],
    ['Watched ', 'watched'],
    ['Viewed ', 'viewed'],
    ['Visited ', 'visited'],
    ['Directions to ', 'directions'],
    ['Explored on ', 'explored'],
    ['Subscribed to ', 'subscribed'],
    ['Saw articles in ', 'saw-articles'],
    ['Dismissed ', 'dismissed'],
    ['Translated ', 'translated'],
    ['Defined ', 'defined'],
    ['Prompted ', 'prompted'],
    ['Disliked ', 'disliked'],
    ['Downloaded ', 'downloaded'],
    ['Initiated ', 'initiated'],
    ['Opened ', 'opened'],
    ['Shared ', 'shared'],
    ['Voted ', 'voted'],
    ['Liked ', 'liked'],
    ['Used ', 'used'],
    ['Said ', 'said'],
];

/**
 * The same sentences when the account isn't in English, their subject in the
 * group: the verb can come after it. `\s`, because Google puts a no-break space
 * before a French colon.
 *
 * Only wordings found in real exports, or in the parsers of people who have one.
 * What is missing is left to `readFromLinks`.
 */
const SENTENCES: ReadonlyArray<readonly [RegExp, string]> = [
    // French
    [/^Vous avez recherché\s+(.+)$/s, 'searched'],
    [/^Recherche effectuée avec\s+(.+)$/s, 'searched'],
    [/^Vous avez regardé\s+(.+)$/s, 'watched'],
    [/^Vous avez consulté\s+(.+)$/s, 'visited'],
    [/^A consulté\s+(.+)$/s, 'viewed'],
    [/^Itinéraire pour\s+(.+)$/s, 'directions'],
    [/^Vous vous êtes abonnée? à\s+(.+)$/s, 'subscribed'],
    [/^A aimé\s+(.+)$/s, 'liked'],
    [/^N['’]a pas aimé\s+(.+)$/s, 'disliked'],
    [/^Vous avez traduit\s+(.+)$/s, 'translated'],
    [/^Vous avez dit\s+(.+)$/s, 'said'],
    [/^Prompt\s*:\s+(.+)$/s, 'prompted'],
    [/^(?:Vous avez utilisé|A utilisé|Application utilisée\s*:)\s+(.+)$/s, 'used'],
    // German
    [/^Gesucht nach:?\s+(.+)$/s, 'searched'],
    [/^Mit\s+(.+)\s+gesucht$/s, 'searched'],
    [/^Route nach\s+(.+)$/s, 'directions'],
    [/^Angesehene\s+(.+)$/s, 'viewed'],
    [/^Mit ["„]Mag ich["“] bewertet:\s+(.+)$/s, 'liked'],
    [/^Mit ["„]Mag ich nicht["“] bewertet:\s+(.+)$/s, 'disliked'],
    [/^Eingegebener Prompt:\s+(.+)$/s, 'prompted'],
    [/^Verwendet:\s+(.+)$/s, 'used'],
    [/^(.+)\s+angesehen$/s, 'seen'],
    [/^(.+)\s+aufgerufen$/s, 'visited'],
    [/^(.+)\s+abonniert$/s, 'subscribed'],
    [/^(.+)\s+übersetzt$/s, 'translated'],
    [/^(.+)\s+gesagt$/s, 'said'],
    [/^(.+)\s+(?:verwendet|genutzt)$/s, 'used'],
    // Italian
    [/^Hai cercato\s+(.+)$/s, 'searched'],
    [/^Hai guardato\s+(.+)$/s, 'watched'],
    // Spanish
    [/^Has buscado\s+(.+)$/s, 'searched'],
    [/^Has visto\s+(.+)$/s, 'watched'],
    // Portuguese
    [/^Assistiu a\s+(.+)$/s, 'watched'],
    // Japanese
    [/^(.+?)\s*を検索しました$/s, 'searched'],
    [/^(.+?)\s*を視聴しました$/s, 'watched'],
];

interface Sentence {
    action: string;
    label: string;
}

function splitTitle(title: string, service: string): Sentence | null {
    for (const [prefix, action] of VERB_PREFIXES) {
        if (title.startsWith(prefix)) {
            return { action, label: title.slice(prefix.length) };
        }
    }
    for (const [sentence, action] of SENTENCES) {
        const label = sentence.exec(title)?.[1];
        if (!label) continue;
        // German has one verb for a video watched and a page viewed.
        if (action === 'seen') {
            return { action: service === 'youtube' ? 'watched' : 'viewed', label };
        }
        return { action, label };
    }
    return null;
}

/** The words a results page was opened for: YouTube's, Google's or Maps'. */
function queryOf(rawUrl: string): string | null {
    let url: URL;
    try {
        url = new URL(rawUrl);
        if (/(^|\.)youtube\.com$/.test(url.hostname)) {
            return url.pathname === '/results' ? url.searchParams.get('search_query') : null;
        }
        if (!/(^|\.)google\.[a-z.]+$/.test(url.hostname)) return null;
        if (url.pathname === '/search') return url.searchParams.get('q');
        const place = /^\/maps\/search\/([^/]+)/.exec(url.pathname)?.[1];
        return place ? decodeURIComponent(place.replace(/\+/g, ' ')) : null;
    } catch {
        return null; // not a URL, or a stray % in it
    }
}

/**
 * What an entry says without its sentence, for a wording not listed above.
 *
 * A search links to its results, and a route ends its description with where it
 * goes. When the title repeats those words, whatever surrounds them is the verb,
 * in any language. A video has no such rule: liking or dismissing one leaves the
 * same link as watching it, so those entries stay `other`.
 */
function readFromLinks(entry: RawMyActivityEntry, service: string): Sentence | null {
    const title = entry.title ?? '';
    const isWrapped = (words: string) => words !== '' && words !== title && title.includes(words);

    const query = (entry.titleUrl && queryOf(entry.titleUrl)?.trim()) || '';
    if (isWrapped(query)) return { action: 'searched', label: query };

    const destination = routeOf(entry.description)?.at(-1)?.trim() ?? '';
    if (service === 'maps' && isWrapped(destination)) {
        return { action: 'directions', label: destination };
    }
    return null;
}

/**
 * A Maps feature id, `0x<hex>:0x<hex>` — the same identifier the Timeline export
 * carries as `placeID`, which is what makes the two sources joinable.
 *
 * Google writes it in two interchangeable places and never in both at once: as
 * an `ftid` query parameter on short links, and inside the `data=` blob of a
 * full map URL, where it follows `!1s`.
 */
const FEATURE_ID = /(?:[?&]ftid=|!1s)(0x[0-9a-f]+:0x[0-9a-f]+)/i;

/**
 * The stable identifier an entry points at, when it has one: a YouTube video id,
 * or a Maps feature id.
 */
function targetIdOf(url: string): string | null {
    return /[?&]v=([\w-]{6,})/.exec(url)?.[1] ?? FEATURE_ID.exec(url)?.[1] ?? null;
}

/** Google's own properties: reaching one of these is not "leaving Google". */
const GOOGLE_HOST =
    /(^|\.)(google\.[a-z.]+|youtube\.com|youtu\.be|googleusercontent\.com|blogger\.com)$/;

/**
 * The host an entry left Google for, or null if it never did.
 *
 * Two things make this less direct than parsing the URL:
 *   - a followed search result is wrapped in a redirect, `google.com/url?q=<real
 *     url>`, so the destination has to be unwrapped out of the query string;
 *   - `www.` and mobile `m.` labels are dropped, so fr.wikipedia.org and
 *     fr.m.wikipedia.org don't sit as two unrelated destinations.
 */
export function externalDomain(rawUrl: string | null): string | null {
    if (!rawUrl) return null;

    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        return null;
    }

    if (/^(www\.)?google\.[a-z.]+$/.test(url.hostname) && url.pathname === '/url') {
        const target = url.searchParams.get('q') ?? url.searchParams.get('url');
        if (!target) return null;
        try {
            url = new URL(target);
        } catch {
            return null;
        }
    }

    const host = url.hostname
        .toLowerCase()
        .replace(/^www\./, '')
        .replace(/(^|\.)m\./, '$1');

    return !host || GOOGLE_HOST.test(host) ? null : host;
}

/** The `@lat,lon` Google embeds in its own map URLs — the subject's position. */
function placeCoordsOf(url: string): { lat: number; lon: number } | null {
    const m = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url);
    return m ? { lat: parseFloat(m[1]), lon: parseFloat(m[2]) } : null;
}

/** The `center=lat,lon` of a locationInfos URL — the user's approximate position. */
function userCoordsOf(url: string): { lat: number; lon: number } | null {
    const m = /[?&]center=(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url);
    return m ? { lat: parseFloat(m[1]), lon: parseFloat(m[2]) } : null;
}

/**
 * A route's stops, first to last, from the lines of `description`.
 *
 * `description` carries two unrelated things depending on the service: a route's
 * "origin\ndestination" on Maps, and — on YouTube ads only — a single line
 * restating the hour already held by `time`. The line count tells them apart, so
 * the rule is shape-based rather than a service check: one line is never a
 * route. Multi-stop routes list their waypoints between the two ends.
 */
function routeOf(description: string | undefined): string[] | null {
    const lines = description?.split('\n') ?? [];
    return lines.length < 2 ? null : lines;
}

/**
 * The detail Google puts on an ad. Most languages keep the "Google Ads" brand;
 * French ("Des annonces Google") and Japanese ("Google 広告から") translate it.
 */
const AD_DETAIL = /Google\s+Ads|annonces\s+Google|Google\s*広告/i;

/** One raw entry into a row, or null if it carries no usable timestamp. */
export function parseActivityEntry(entry: RawMyActivityEntry): ActivityRow | null {
    if (!entry.time) return null;
    const clock = wallClock(entry.time);
    if (!clock) return null;

    // `products` names the service; `header` is not a substitute — for Video
    // Search it holds the domain that was searched ("youtube.com", "tf1.fr").
    const service = serviceOf(entry.products?.[0] ?? entry.header ?? 'unknown');
    const title = entry.title ?? '';
    const { action, label } = splitTitle(title, service) ??
        readFromLinks(entry, service) ?? { action: 'other', label: title };

    const url = entry.titleUrl ?? null;
    const place = url ? placeCoordsOf(url) : null;

    const locationInfo = entry.locationInfos?.[0];
    const user = locationInfo?.url ? userCoordsOf(locationInfo.url) : null;

    return {
        timestamp: clock.timestamp,
        date: clock.date,
        service,
        action,
        label,
        secondary: entry.subtitles?.[0]?.name ?? null,
        secondaryUrl: entry.subtitles?.[0]?.url ?? null,
        targetId: url ? targetIdOf(url) : null,
        url,
        domain: externalDomain(url),
        origin: routeOf(entry.description)?.[0].trim() || null,
        placeLat: place?.lat ?? null,
        placeLon: place?.lon ?? null,
        lat: user?.lat ?? null,
        lon: user?.lon ?? null,
        locSource: user ? (locationInfo?.source ?? null) : null,
        isAd: entry.details?.some((d) => AD_DETAIL.test(d.name ?? '')) ?? false,
    };
}

/** A Google results page of the web: `tbm` or `udm` make it one of images, videos, news… */
const isWebResults = (url: string): boolean =>
    /^https?:\/\/(?:www\.)?google\.[a-z.]+\/search\?/.test(url) && !/[?&](?:tbm|udm)=/.test(url);

/**
 * How many web searches each service holds that `SERVICE_NAMES` doesn't know, in
 * an export that isn't in English: there, Search always goes by its own name.
 */
function countWebSearch(
    counts: Map<string, number>,
    { service, action, url }: ActivityRow,
    title: string
): void {
    if (action !== 'searched' || !url || !isWebResults(url)) return;
    if (title.startsWith('Searched ') || service === 'unknown') return;
    if (service === 'youtube' || Object.values(SERVICE_NAMES).includes(service)) return;
    counts.set(service, (counts.get(service) ?? 0) + 1);
}

/**
 * Gives Search its slug when its name in the export's language isn't one of
 * `SERVICE_NAMES`: it is the service with the most web searches. All of its rows
 * take it, the pages visited from a result too.
 */
function nameWebSearch(rows: ActivityRow[], counts: ReadonlyMap<string, number>): void {
    if (counts.size === 0 || rows.some((row) => row.service === 'search')) return;
    const [[named]] = [...counts].sort((a, b) => b[1] - a[1]);
    for (const row of rows) if (row.service === named) row.service = 'search';
}

export const googleActivityParser: SourceParser = {
    id: 'google-activity',

    match(entry: ImportEntry, peek: string): number {
        // Shape is required, never the path alone: a Takeout also ships plenty of
        // unrelated JSON, and claiming those would swallow them silently.
        const looksLikeActivity =
            /^\s*\[\s*\{/.test(peek) &&
            peek.includes('"header"') &&
            peek.includes('"title"') &&
            peek.includes('"time"');
        if (!looksLikeActivity) return 0;

        // Takeout names every one of these files "My Activity.json"; a renamed or
        // hand-split export still matches on shape, just less confidently.
        return /my ?activity/i.test(entry.path) ? 3 : 2;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const rows: ActivityRow[] = [];
        const webSearches = new Map<string, number>();

        // One entry at a time, and nothing kept beyond the rows: a service's file
        // can run to hundreds of megabytes, more than a string can hold.
        for (const entry of entries) {
            try {
                await forEachJsonItem(chunksOf(entry), (item) => {
                    const raw = item as RawMyActivityEntry;
                    const row = parseActivityEntry(raw);
                    if (!row) return;
                    rows.push(row);
                    countWebSearch(webSearches, row, raw.title ?? '');
                });
            } catch (error) {
                // A damaged service file shouldn't sink the whole export.
                console.warn(`Could not read "${entry.path}":`, error);
            }
        }
        nameWebSearch(rows, webSearches);

        return { activity: rows };
    },
};
