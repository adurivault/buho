import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type {
    ActivityDay,
    DayEntry,
    NamedCount,
    ServiceCount,
} from '#lib/data/queries/activityGuideQueries.ts';
import type { RawMyActivityEntry } from '#lib/types/googleActivity.ts';
import { serviceLabel } from '#lib/data/queries/activityQueries.ts';
import type { DayValue } from './d3/yearStrips';
import { jsonLines, type RecordLine } from './jsonListing';

/**
 * What the Google activity guide works out before drawing, as plain functions
 * over plain rows, so each figure its prose quotes can be tested.
 */

/**
 * A search as Takeout writes it, with the location Google estimated.
 * Invented: the query is nobody's.
 */
export const EXAMPLE_SEARCH: RawMyActivityEntry = {
    header: 'Search',
    title: 'Searched for bike repair near me',
    titleUrl: 'https://www.google.com/search?q=bike+repair+near+me',
    time: '2024-03-02T09:00:00.000Z',
    products: ['Search'],
    activityControls: ['Web & App Activity'],
    locationInfos: [{ name: 'At this general area', source: 'From your device' }],
};

/** A video watched, as Takeout writes it. Invented: the video and the channel are nobody's. */
export const EXAMPLE_VIDEO: RawMyActivityEntry = {
    header: 'YouTube',
    title: 'Watched How Tides Work',
    titleUrl: 'https://www.youtube.com/watch?v=example01',
    subtitles: [{ name: 'Ocean Notes', url: 'https://www.youtube.com/channel/example' }],
    time: '2024-03-01T20:10:00.000Z',
    products: ['YouTube'],
    activityControls: ['YouTube watch history'],
};

/** What to say beside each field of the search, first mention only. */
const SEARCH_NOTES: Record<string, string> = {
    header: 'The service',
    title: 'What you typed',
    titleUrl: 'The search, as a link',
    time: 'When, in UTC',
    activityControls: 'The setting it was saved under',
    locationInfos: 'Your approximate location',
    source: 'Its source',
};

/** The same for the video, where the missing field is the point. */
const VIDEO_NOTES: Record<string, string> = {
    header: 'The service',
    title: 'The video, after “Watched”',
    titleUrl: 'Its link, with the video’s code',
    name: 'The channel',
    time: 'When. No duration anywhere.',
    activityControls: 'The setting it was saved under',
};

/**
 * Lines as `jsonLines` lays them out, but a list of plain values kept on one
 * line, `["YouTube"]`, the way a reader skims it.
 */
function compactLines(
    value: unknown,
    options: { key?: string; indent?: number; comma?: boolean } = {}
): RecordLine[] {
    const { key, indent = 0, comma = false } = options;
    const flat =
        Array.isArray(value) && value.every((item) => item === null || typeof item !== 'object');
    if (flat) return [{ indent, key, value: JSON.stringify(value), tone: 'string', comma }];
    if (value === null || typeof value !== 'object') return jsonLines(value, options);
    const entries: Array<[string | undefined, unknown]> = Array.isArray(value)
        ? value.map((item) => [undefined, item])
        : Object.entries(value as Record<string, unknown>);
    const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
    return [
        { indent, key, value: open },
        ...entries.flatMap(([childKey, child], index) =>
            compactLines(child, {
                key: childKey,
                indent: indent + 1,
                comma: index < entries.length - 1,
            })
        ),
        { indent, value: close, comma },
    ];
}

/** One entry as a listing, a note beside the first line of each field it explains. */
function entryListing(entry: RawMyActivityEntry, notes: Record<string, string>): RecordLine[] {
    const said = new Set<string>();
    return compactLines(entry).map((line) => {
        const note = line.key !== undefined ? notes[line.key] : undefined;
        if (!note || said.has(line.key!)) return line;
        said.add(line.key!);
        return { ...line, note };
    });
}

export const searchListing = (): RecordLine[] => entryListing(EXAMPLE_SEARCH, SEARCH_NOTES);
export const videoListing = (): RecordLine[] => entryListing(EXAMPLE_VIDEO, VIDEO_NOTES);

/** The verb as Takeout spells it, from the action stored for it. */
const ACTION_WORDS: Record<string, string> = {
    watched: 'Watched',
    searched: 'Searched for',
    viewed: 'Viewed',
    visited: 'Visited',
    directions: 'Directions to',
    explored: 'Explored on',
    subscribed: 'Subscribed to',
    'saw-articles': 'Saw articles in',
    dismissed: 'Dismissed',
    translated: 'Translated',
    defined: 'Defined',
    prompted: 'Prompted',
    disliked: 'Disliked',
    downloaded: 'Downloaded',
    opened: 'Opened',
    shared: 'Shared',
    liked: 'Liked',
    used: 'Used',
    said: 'Said',
};

/** An entry's title again, verb and subject: "Watched How Tides Work". */
export function entryTitle(action: string, label: string): string {
    const verb = ACTION_WORDS[action];
    return verb ? `${verb} ${label}`.trim() : label;
}

export interface ServiceChoice {
    /** A service slug, or `all`. */
    key: string;
    label: string;
}

/** "All", then the services with the most entries: the choice over the weekday grid. */
export function serviceChoices(services: ServiceCount[], limit = 4): ServiceChoice[] {
    return [
        { key: 'all', label: 'All' },
        ...services.slice(0, limit).map((service) => ({
            key: service.service,
            label: serviceLabel(service.service),
        })),
    ];
}

/** Named counts as ranked rows, each bar against the first. */
export function countRows(counts: NamedCount[]): RankedRow[] {
    const most = counts[0]?.entries ?? 0;
    return counts.map((count) => ({
        id: count.name,
        label: count.name,
        figure: count.entries.toLocaleString(),
        share: most > 0 ? count.entries / most : 0,
    }));
}

/** A day's entries as ticks; ads drawn pale, since nobody chose them. */
export function entryMarks(entries: DayEntry[]): DayMark[] {
    return entries.map((entry, index) => ({
        id: String(index),
        start: entry.minute,
        title: `${entry.at.slice(11, 16)} · ${serviceLabel(entry.service)}`,
        lines: [
            entryTitle(entry.action, entry.label),
            ...(entry.secondary ? [entry.secondary] : []),
            ...(entry.isAd ? ['An ad'] : []),
        ],
        faint: entry.isAd,
    }));
}

/** A full day, but not the record: the record is usually a one-off. */
export function focusDay(days: ActivityDay[]): string | null {
    if (days.length === 0) return null;
    const ranked = [...days].sort((a, b) => a.entries - b.entries || (a.date < b.date ? -1 : 1));
    return ranked[Math.round(0.85 * (ranked.length - 1))].date;
}

/** The busiest day there is. */
export function busiestDay(days: ActivityDay[]): ActivityDay | null {
    let best: ActivityDay | null = null;
    for (const day of days) if (!best || day.entries > best.entries) best = day;
    return best;
}

export function dailyEntries(days: ActivityDay[]): DayValue[] {
    return days.map((day) => ({ date: day.date, value: day.entries }));
}
