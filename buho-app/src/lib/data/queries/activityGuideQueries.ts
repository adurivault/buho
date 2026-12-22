import { query } from '#lib/data/db/index.ts';
import { tableWithin, type DateRange, type SqlNumber, type SqlText } from './common';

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
    /** Days with at least one entry. */
    days: number;
    /** Days from the first entry's to the last's, both counted. */
    spanDays: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Most entries first. */
    services: ServiceCount[];
    /** Entries with a location Google estimated. */
    located: number;
    /** Entries Google marks "From Google Ads". */
    ads: number;
}

const EMPTY_SUMMARY: ActivitySummary = {
    entries: 0,
    days: 0,
    spanDays: 0,
    firstDate: null,
    lastDate: null,
    services: [],
    located: 0,
    ads: 0,
};

/** What the export adds up to. */
export async function getActivitySummary(dateRange?: DateRange): Promise<ActivitySummary> {
    const totals = `
        SELECT
            CAST(COUNT(*) AS INTEGER) AS entries,
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(COALESCE(date_diff('day', MIN(date), MAX(date)) + 1, 0) AS INTEGER) AS span_days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COUNT(*) FILTER (WHERE lat IS NOT NULL) AS INTEGER) AS located,
            CAST(COUNT(*) FILTER (WHERE is_ad) AS INTEGER) AS ads
        FROM ${tableWithin('google_activity', dateRange)}
    `;
    const services = `
        SELECT service, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        GROUP BY service
        ORDER BY entries DESC, service
    `;
    try {
        const [[row], serviceRows] = await Promise.all([
            query<{
                entries: SqlNumber;
                days: SqlNumber;
                spanDays: SqlNumber;
                firstDate: SqlText;
                lastDate: SqlText;
                located: SqlNumber;
                ads: SqlNumber;
            }>(totals),
            query<{ service: SqlText; entries: SqlNumber }>(services),
        ]);
        if (!row) return EMPTY_SUMMARY;
        return {
            entries: Number(row.entries ?? 0),
            days: Number(row.days ?? 0),
            spanDays: Number(row.spanDays ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            services: serviceRows.map((service) => ({
                service: service.service ?? 'unknown',
                entries: Number(service.entries ?? 0),
            })),
            located: Number(row.located ?? 0),
            ads: Number(row.ads ?? 0),
        };
    } catch (error) {
        console.error('Error fetching the activity summary:', error);
        return EMPTY_SUMMARY;
    }
}

export interface ActivityDay {
    /** `YYYY-MM-DD`. */
    date: string;
    entries: number;
}

/** Entries per day, for the day picker and the year strips. */
export async function getActivityDays(): Promise<ActivityDay[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(COUNT(*) AS INTEGER) AS entries
        FROM google_activity
        WHERE date IS NOT NULL
        GROUP BY date
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; entries: SqlNumber }>(sql);
        return rows.map((row) => ({ date: row.date, entries: Number(row.entries ?? 0) }));
    } catch (error) {
        console.error('Error fetching the activity days:', error);
        return [];
    }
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
    try {
        const rows = await query<{
            at: string;
            minute: SqlNumber;
            service: SqlText;
            action: SqlText;
            label: SqlText;
            secondary: SqlText;
            isAd: boolean | null;
        }>(sql, [date]);
        return rows.map((row) => ({
            at: row.at,
            minute: Number(row.minute ?? 0),
            service: row.service ?? 'unknown',
            action: row.action ?? 'other',
            label: row.label ?? '',
            secondary: row.secondary ?? null,
            isAd: Boolean(row.isAd),
        }));
    } catch (error) {
        console.error('Error fetching the day of activity:', error);
        return [];
    }
}

export interface ActivityPoint {
    /** The day, epoch milliseconds at midnight UTC. */
    x: number;
    /** Fractional hour of the day. */
    y: number;
    matched: true;
    metadata: Record<string, unknown>;
}

/** Every entry as a dot, by day and time of day. */
export async function getActivityPoints(dateRange?: DateRange): Promise<ActivityPoint[]> {
    const sql = `
        SELECT
            CAST(epoch(DATE(timestamp)) * 1000 AS BIGINT) AS x,
            CAST(hour(timestamp) + minute(timestamp) / 60.0 + second(timestamp) / 3600.0 AS DOUBLE)
                AS y,
            CAST(timestamp AS VARCHAR) AS at,
            service,
            action,
            LEFT(COALESCE(label, ''), 120) AS label
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE timestamp IS NOT NULL
        ORDER BY timestamp
    `;
    try {
        const rows = await query<{
            x: SqlNumber;
            y: SqlNumber;
            at: string;
            service: SqlText;
            action: SqlText;
            label: SqlText;
        }>(sql);
        return rows.map((row) => ({
            x: Number(row.x),
            y: Number(row.y),
            matched: true,
            metadata: {
                at: row.at,
                service: row.service ?? 'unknown',
                action: row.action ?? 'other',
                label: row.label ?? '',
            },
        }));
    } catch (error) {
        console.error('Error fetching the activity points:', error);
        return [];
    }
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

const EMPTY_YOUTUBE: YouTubeNames = {
    channels: [],
    replays: [],
    watched: 0,
    videos: 0,
    replayed: 0,
    ads: 0,
};

/**
 * The channels watched most, and the videos watched again: the same video id
 * coming back in the history. Ads are left out of both, and counted apart.
 */
export async function getYouTubeNames(limit = 8, dateRange?: DateRange): Promise<YouTubeNames> {
    const top = Math.max(1, Math.floor(limit));
    const watched = `service = 'youtube' AND action = 'watched' AND NOT COALESCE(is_ad, FALSE)`;
    const channels = `
        SELECT secondary AS name, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${watched} AND secondary IS NOT NULL
        GROUP BY secondary
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const replays = `
        SELECT ARG_MAX(label, timestamp) AS name, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${watched} AND target_id IS NOT NULL
        GROUP BY target_id
        HAVING COUNT(*) > 1
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const totals = `
        SELECT
            CAST(COUNT(*) AS INTEGER) AS watched,
            CAST(COUNT(DISTINCT target_id) AS INTEGER) AS videos,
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
    try {
        const [channelRows, replayRows, [total]] = await Promise.all([
            query<{ name: SqlText; entries: SqlNumber }>(channels),
            query<{ name: SqlText; entries: SqlNumber }>(replays),
            query<{
                watched: SqlNumber;
                videos: SqlNumber;
                replayed: SqlNumber;
                ads: SqlNumber;
            }>(totals),
        ]);
        return {
            channels: named(channelRows),
            replays: named(replayRows),
            watched: Number(total?.watched ?? 0),
            videos: Number(total?.videos ?? 0),
            replayed: Number(total?.replayed ?? 0),
            ads: Number(total?.ads ?? 0),
        };
    } catch (error) {
        console.error('Error fetching the YouTube names:', error);
        return EMPTY_YOUTUBE;
    }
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

const EMPTY_SEARCH: SearchNames = { searches: [], sites: [], made: 0, distinct: 0, siteCount: 0 };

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
        SELECT ARG_MAX(label, timestamp) AS name, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${searched}
        GROUP BY LOWER(TRIM(label))
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const sites = `
        SELECT domain AS name, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE ${visited}
        GROUP BY domain
        ORDER BY entries DESC, name
        LIMIT ${top}
    `;
    const totals = `
        SELECT
            CAST(COUNT(*) FILTER (WHERE ${searched}) AS INTEGER) AS made,
            CAST(COUNT(DISTINCT LOWER(TRIM(label))) FILTER (WHERE ${searched}) AS INTEGER)
                AS distinct_searches,
            CAST(COUNT(DISTINCT domain) FILTER (WHERE ${visited}) AS INTEGER) AS site_count
        FROM ${tableWithin('google_activity', dateRange)}
    `;
    try {
        const [searchRows, siteRows, [total]] = await Promise.all([
            query<{ name: SqlText; entries: SqlNumber }>(searches),
            query<{ name: SqlText; entries: SqlNumber }>(sites),
            query<{ made: SqlNumber; distinctSearches: SqlNumber; siteCount: SqlNumber }>(totals),
        ]);
        return {
            searches: named(searchRows),
            sites: named(siteRows),
            made: Number(total?.made ?? 0),
            distinct: Number(total?.distinctSearches ?? 0),
            siteCount: Number(total?.siteCount ?? 0),
        };
    } catch (error) {
        console.error('Error fetching the searches:', error);
        return EMPTY_SEARCH;
    }
}

function named(rows: { name: SqlText; entries: SqlNumber }[]): NamedCount[] {
    return rows.map((row) => ({ name: row.name ?? '', entries: Number(row.entries ?? 0) }));
}

/** Located entries by the source listed beside the location: device, IP, home… */
export async function getLocationSources(dateRange?: DateRange): Promise<NamedCount[]> {
    const sql = `
        SELECT COALESCE(NULLIF(loc_source, ''), 'Not said') AS name, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE lat IS NOT NULL
        GROUP BY 1
        ORDER BY entries DESC, name
    `;
    try {
        const rows = await query<{ name: SqlText; entries: SqlNumber }>(sql);
        return rows.map((row) => ({ name: row.name ?? '', entries: Number(row.entries ?? 0) }));
    } catch (error) {
        console.error('Error fetching the location sources:', error);
        return [];
    }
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
            CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE lat IS NOT NULL AND lon IS NOT NULL
        GROUP BY 1, 2
        ORDER BY entries DESC
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    try {
        const rows = await query<{ lat: SqlNumber; lon: SqlNumber; entries: SqlNumber }>(sql);
        return rows.map((row) => ({
            lat: Number(row.lat),
            lon: Number(row.lon),
            entries: Number(row.entries ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the placed spots:', error);
        return [];
    }
}

export interface WeekHourCount {
    /** 0 is Sunday, as DuckDB's `dayofweek` counts. */
    dow: number;
    hour: number;
    entries: number;
}

/**
 * Entries by weekday and hour of their stored local time, for one service or
 * all of them. The service goes in as a value.
 */
export async function getWeekHours(
    service: string | null = null,
    dateRange?: DateRange
): Promise<WeekHourCount[]> {
    const sql = `
        SELECT
            CAST(dayofweek(timestamp) AS INTEGER) AS dow,
            CAST(hour(timestamp) AS INTEGER) AS hour,
            CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE timestamp IS NOT NULL${service ? ' AND service = ?' : ''}
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    try {
        const rows = await query<{ dow: SqlNumber; hour: SqlNumber; entries: SqlNumber }>(
            sql,
            service ? [service] : undefined
        );
        return rows.map((row) => ({
            dow: Number(row.dow),
            hour: Number(row.hour),
            entries: Number(row.entries ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the activity by weekday and hour:', error);
        return [];
    }
}

/**
 * Searches per day: all of them, or those whose words contain `word`, case
 * aside. The word goes in as a value, and `contains` reads it as plain text,
 * so a `%` or `_` typed into it only matches itself.
 */
export async function getSearchDays(word = '', dateRange?: DateRange): Promise<ActivityDay[]> {
    const needle = word.trim();
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(COUNT(*) AS INTEGER) AS entries
        FROM ${tableWithin('google_activity', dateRange)}
        WHERE service = 'search' AND action = 'searched' AND COALESCE(label, '') <> ''
            AND date IS NOT NULL${needle ? ' AND contains(lower(label), lower(?))' : ''}
        GROUP BY date
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; entries: SqlNumber }>(
            sql,
            needle ? [needle] : undefined
        );
        return rows.map((row) => ({ date: row.date, entries: Number(row.entries ?? 0) }));
    } catch (error) {
        console.error('Error fetching the searches per day:', error);
        return [];
    }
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
        WHERE timestamp IS NOT NULL AND NOT COALESCE(is_ad, FALSE)
        ORDER BY timestamp
        LIMIT 1
    `;
    try {
        const [row] = await query<{
            at: string;
            service: SqlText;
            action: SqlText;
            label: SqlText;
        }>(sql);
        if (!row) return null;
        return {
            at: row.at,
            service: row.service ?? 'unknown',
            action: row.action ?? 'other',
            label: row.label ?? '',
        };
    } catch (error) {
        console.error('Error fetching the oldest entry:', error);
        return null;
    }
}
