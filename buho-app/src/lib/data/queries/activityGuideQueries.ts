import { TIME_POINT_SQL } from './points';
import type { TimePoint } from '#lib/visualizations/constellation.ts';
import { query } from '#lib/data/db/index.ts';
import { tableWithin, type DateRange, type DayAmount, type WeekHourCell } from './common';

/**
 * The Google activity guide's questions about `google_activity`: what the
 * export adds up to, the locations Google estimated, the searches and the
 * videos, one day of it, the weekday and hour of every entry, and how far
 * back it goes.
 *
 * Unfiltered on purpose: the guide describes the whole export before anybody
 * starts narrowing it down. The Explorer has the filterable versions.
 */

export interface ServiceCount {
    /** The slug stored in `service`: youtube, search, maps… */
    service: string;
    entries: number;
}

export interface ActivitySummary {
    entries: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Most entries first. */
    services: ServiceCount[];
    /** Entries with a location Google estimated. */
    located: number;
    /** Entries Google marks "From Google Ads". */
    ads: number;
}

/** What the export adds up to. */
export async function getActivitySummary(dateRange?: DateRange): Promise<ActivitySummary> {
    const totals = `
        SELECT
            COUNT(*) AS entries,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            COUNT(*) FILTER (WHERE lat IS NOT NULL) AS located,
            COUNT(*) FILTER (WHERE is_ad) AS ads
        FROM ${tableWithin('google_activity', dateRange)}
    `;
    const services = `
        SELECT service, COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        GROUP BY service
        ORDER BY entries DESC, service
    `;
    const [[row], serviceRows] = await Promise.all([
        query<Omit<ActivitySummary, 'services'>>(totals),
        query<{ service: string | null; entries: number }>(services),
    ]);
    return {
        ...row,
        services: serviceRows.map((service) => ({
            service: service.service ?? 'unknown',
            entries: service.entries,
        })),
    };
}

/** Entries per day, for the day picker and the year strips. */
export async function getActivityDays(): Promise<DayAmount[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, COUNT(*) AS value
        FROM google_activity
        GROUP BY date
        ORDER BY date
    `;
    return query<DayAmount>(sql);
}

export interface DayEntry {
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`. */
    at: string;
    /** Minutes after midnight. */
    minute: number;
    service: string;
    action: string;
    label: string;
    /** The YouTube channel, when there is one. */
    secondary: string | null;
    isAd: boolean;
}

/** One day's entries, every service at once, in order. */
export async function getDayEntries(date: string): Promise<DayEntry[]> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS at,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            service,
            action,
            COALESCE(label, '') AS label,
            secondary,
            COALESCE(is_ad, FALSE) AS is_ad
        FROM google_activity
        WHERE date = CAST(? AS DATE)
        ORDER BY timestamp
    `;
    const rows = await query<
        Omit<DayEntry, 'service' | 'action' | 'label' | 'isAd'> & {
            service: string | null;
            action: string | null;
            label: string | null;
            isAd: boolean | null;
        }
    >(sql, [date]);
    return rows.map((row) => ({
        ...row,
        service: row.service ?? 'unknown',
        action: row.action ?? 'other',
        label: row.label ?? '',
        isAd: Boolean(row.isAd),
    }));
}

export interface ActivityPoint extends TimePoint {
    service: string;
    action: string;
    label: string;
}

/** Every entry as a dot, by day and time of day. */
export async function getActivityPoints(dateRange?: DateRange): Promise<ActivityPoint[]> {
    return query<ActivityPoint>(`
        SELECT ${TIME_POINT_SQL}, service, action, LEFT(COALESCE(label, ''), 120) AS label
        FROM ${tableWithin('google_activity', dateRange)}
        ORDER BY timestamp
    `);
}

export interface NamedCount {
    name: string;
    entries: number;
}

export interface YouTubeNames {
    /** Channels, by videos watched. */
    channels: NamedCount[];
    /** Videos watched more than once, by how many times. */
    replays: NamedCount[];
    /** Videos watched, ads left out. */
    watched: number;
    /** Distinct videos among them. */
    videos: number;
    /** Distinct videos watched more than once. */
    replayed: number;
    /** YouTube entries marked "From Google Ads". */
    ads: number;
}

/**
 * The channels watched most, and the videos watched again: the same video id
 * coming back in the history. Ads are left out of both, and counted apart.
 */
export async function getYouTubeNames(limit = 8, dateRange?: DateRange): Promise<YouTubeNames> {
    const top = Math.max(1, Math.floor(limit));
    const watched = `service = 'youtube' AND action = 'watched' AND NOT COALESCE(is_ad, FALSE)`;
    const channels = `
        SELECT secondary AS name, COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${watched} AND secondary IS NOT NULL
        GROUP BY secondary
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const replays = `
        SELECT ARG_MAX(label, timestamp) AS name, COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${watched} AND target_id IS NOT NULL
        GROUP BY target_id
        HAVING COUNT(*) > 1
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const totals = `
        SELECT
            COUNT(*) AS watched,
            COUNT(DISTINCT target_id) AS videos,
            CAST((
                SELECT COUNT(*) FROM (
                    SELECT target_id FROM ${tableWithin('google_activity', dateRange)}
                    WHERE ${watched} AND target_id IS NOT NULL
                    GROUP BY target_id HAVING COUNT(*) > 1
                )
            ) AS INTEGER) AS replayed,
            CAST((
                SELECT COUNT(*) FROM ${tableWithin('google_activity', dateRange)}
                WHERE service = 'youtube' AND COALESCE(is_ad, FALSE)
            ) AS INTEGER) AS ads
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${watched}
    `;
    const [channelRows, replayRows, [total]] = await Promise.all([
        query<{ name: string | null; entries: number }>(channels),
        query<{ name: string | null; entries: number }>(replays),
        query<{
            watched: number;
            videos: number;
            replayed: number;
            ads: number;
        }>(totals),
    ]);
    return {
        channels: named(channelRows),
        replays: named(replayRows),
        watched: total.watched,
        videos: total.videos,
        replayed: total.replayed,
        ads: total.ads,
    };
}

export interface SearchNames {
    /** The searches made most often, word for word. */
    searches: NamedCount[];
    /** The sites a search result led to, outside Google. */
    sites: NamedCount[];
    /** Searches made on Search. */
    made: number;
    /** Distinct ones among them, case aside. */
    distinct: number;
    /** Distinct sites reached from a result. */
    siteCount: number;
}

/**
 * The searches typed most often on Search, and the sites their results led
 * to. Only Search's own "Visited" entries count as sites: a Chrome history in
 * the same export has addresses too, but nobody reached those from a search.
 */
export async function getSearchNames(limit = 8, dateRange?: DateRange): Promise<SearchNames> {
    const top = Math.max(1, Math.floor(limit));
    const searched = `service = 'search' AND action = 'searched' AND COALESCE(label, '') <> ''`;
    const visited = `service = 'search' AND domain IS NOT NULL`;
    const searches = `
        SELECT ARG_MAX(label, timestamp) AS name, COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${searched}
        GROUP BY LOWER(TRIM(label))
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const sites = `
        SELECT domain AS name, COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${visited}
        GROUP BY domain
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const totals = `
        SELECT
            COUNT(*) FILTER (WHERE ${searched}) AS made,
            COUNT(DISTINCT LOWER(TRIM(label))) FILTER (WHERE ${searched})
                AS distinct_searches,
            COUNT(DISTINCT domain) FILTER (WHERE ${visited}) AS site_count
        FROM ${tableWithin('google_activity', dateRange)}
    `;
    const [searchRows, siteRows, [total]] = await Promise.all([
        query<{ name: string | null; entries: number }>(searches),
        query<{ name: string | null; entries: number }>(sites),
        query<{ made: number; distinctSearches: number; siteCount: number }>(totals),
    ]);
    return {
        searches: named(searchRows),
        sites: named(siteRows),
        made: total.made,
        distinct: total.distinctSearches,
        siteCount: total.siteCount,
    };
}

function named(rows: { name: string | null; entries: number }[]): NamedCount[] {
    return rows.map((row) => ({ name: row.name ?? '', entries: row.entries }));
}

/** Located entries by the source listed beside the location: device, IP, home… */
export async function getLocationSources(dateRange?: DateRange): Promise<NamedCount[]> {
    const sql = `
        SELECT COALESCE(NULLIF(loc_source, ''), 'Not said') AS name, COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE lat IS NOT NULL
        GROUP BY 1
        ORDER BY entries DESC, name
    `;
    const rows = await query<{ name: string | null; entries: number }>(sql);
    return rows.map((row) => ({ name: row.name ?? '', entries: row.entries }));
}

export interface PlacedSpot {
    lat: number;
    lon: number;
    /** Entries located there. */
    entries: number;
}

/** At most this many spots go on the map. */
export const SPOT_LIMIT = 3000;

/**
 * The locations Google estimated, merged where they round to the same third
 * decimal, about a hundred metres: the positions are coarse, and the same
 * "general area" is repeated for weeks.
 */
export async function getPlacedSpots(
    limit = SPOT_LIMIT,
    dateRange?: DateRange
): Promise<PlacedSpot[]> {
    const sql = `
        SELECT
            CAST(ROUND(lat, 3) AS DOUBLE) AS lat,
            CAST(ROUND(lon, 3) AS DOUBLE) AS lon,
            COUNT(*) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE lat IS NOT NULL AND lon IS NOT NULL
        GROUP BY 1, 2
        ORDER BY entries DESC
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    return query<PlacedSpot>(sql);
}

/**
 * Entries by weekday and hour of their stored local time, for one service or
 * all of them. The service goes in as a value.
 */
export async function getWeekHours(
    service: string | null = null,
    dateRange?: DateRange
): Promise<WeekHourCell[]> {
    const sql = `
        SELECT
            CAST(dayofweek(timestamp) AS INTEGER) AS dow,
            CAST(hour(timestamp) AS INTEGER) AS hour,
            COUNT(*) AS value
        FROM ${tableWithin('google_activity', dateRange)}
        ${service ? 'WHERE service = ?' : ''}
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    return query<WeekHourCell>(sql, service ? [service] : undefined);
}

/**
 * Searches per day: all of them, or those whose words contain `word`, case
 * aside. The word goes in as a value, and `contains` reads it as plain text,
 * so a `%` or `_` typed into it only matches itself.
 */
export async function getSearchDays(word = '', dateRange?: DateRange): Promise<DayAmount[]> {
    const needle = word.trim();
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, COUNT(*) AS value
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE service = 'search' AND action = 'searched' AND COALESCE(label, '') <> ''${needle ? ' AND contains(lower(label), lower(?))' : ''}
        GROUP BY date
        ORDER BY date
    `;
    return query<DayAmount>(sql, needle ? [needle] : undefined);
}

export interface OldestEntry {
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`. */
    at: string;
    service: string;
    action: string;
    label: string;
}

/** The oldest entry left in the export, ads aside. */
export async function getOldestEntry(): Promise<OldestEntry | null> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS at,
            service,
            action,
            LEFT(COALESCE(label, ''), 120) AS label
        FROM google_activity
        WHERE NOT COALESCE(is_ad, FALSE)
        ORDER BY timestamp
        LIMIT 1
    `;
    const [row] = await query<{
        at: string;
        service: string | null;
        action: string | null;
        label: string | null;
    }>(sql);
    if (!row) return null;
    return {
        at: row.at,
        service: row.service ?? 'unknown',
        action: row.action ?? 'other',
        label: row.label ?? '',
    };
}
