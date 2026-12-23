import { query } from '../db';
import type { PlaySource } from '#lib/types/play.ts';
import { trackKeySql } from '../sql/trackKey';
import { measureConditions, measureSql, type Measure } from '../sql/measure';
import {
    tableWithin,
    whereClause,
    type DateRange,
    type DayAmount,
    type WeekHourCell,
} from './common';
import { TIME_POINT_SQL } from './points';
import type { TimePoint } from '#lib/visualizations/constellation.ts';

/**
 * The listening guides' questions about single fields of `plays`: how long a
 * play lasted, why it started and stopped, which device and country it came
 * from, the flags almost nobody reads, and the row itself.
 *
 * There is one guide per service, and each question reads that service's rows
 * only: a Deezer play never went through Spotify's JSON. The Explorer has its
 * own, filterable versions of the same dimensions; these stay unfiltered
 * otherwise, since a guide describes the whole export before anybody starts
 * narrowing it down.
 */

/** Width of one bar of the play-length histogram. */
export const PLAY_LENGTH_BIN_MS = 5_000;
/** The last bar, which holds everything from ten minutes up. */
export const PLAY_LENGTH_LAST_BIN = 120;

export interface PlayLengthBin {
    /** `ms_played` over the bin width, capped at {@link PLAY_LENGTH_LAST_BIN}. */
    bin: number;
    plays: number;
    minutes: number;
}

/**
 * Plays by how long they actually lasted, in five-second bins.
 *
 * Only rows that carry a duration: a Last.fm scrobble has none, and counting it
 * as a play of zero seconds would invent a pile of skips.
 */
export async function getPlayLengthBins(
    source: PlaySource,
    dateRange?: DateRange
): Promise<PlayLengthBin[]> {
    const sql = `
        SELECT
            CAST(LEAST(FLOOR(ms_played / ${PLAY_LENGTH_BIN_MS}), ${PLAY_LENGTH_LAST_BIN}) AS INTEGER) AS bin,
            COUNT(*) AS plays,
            SUM(ms_played) / 60000.0 AS minutes
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ? AND ms_played IS NOT NULL AND ms_played >= 0
        GROUP BY 1
        ORDER BY 1
    `;
    const rows = await query<{ bin: number; plays: number; minutes: number | null }>(sql, [source]);
    return rows.map((row) => ({
        bin: row.bin,
        plays: row.plays,
        minutes: row.minutes ?? 0,
    }));
}

export interface ReasonCount {
    /** Spotify's own code, as the export spells it: `trackdone`, `fwdbtn`… */
    reason: string;
    plays: number;
}

export interface PlayReasons {
    start: ReasonCount[];
    end: ReasonCount[];
}

/** How plays began and how they stopped, most common first. Spotify rows only carry these. */
export async function getPlayReasons(
    source: PlaySource,
    dateRange?: DateRange
): Promise<PlayReasons> {
    const sql = `
        SELECT 'start' AS side, reason_start AS reason, COUNT(*) AS plays
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ? AND reason_start IS NOT NULL AND reason_start <> ''
        GROUP BY reason_start
        UNION ALL
        SELECT 'end' AS side, reason_end AS reason, COUNT(*) AS plays
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ? AND reason_end IS NOT NULL AND reason_end <> ''
        GROUP BY reason_end
        ORDER BY plays DESC, reason
    `;
    const rows = await query<{ side: string; reason: string; plays: number }>(sql, [
        source,
        source,
    ]);
    const pick = (side: string) =>
        rows
            .filter((row) => row.side === side)
            .map((row) => ({ reason: row.reason, plays: row.plays }));
    return { start: pick('start'), end: pick('end') };
}

export type PresenceKind = 'device' | 'country';

export interface PresenceCell {
    kind: PresenceKind;
    /** A device family (`Android`, `macOS`…) or a two-letter country code. */
    lane: string;
    /** `YYYY-MM`. */
    month: string;
    plays: number;
}

/**
 * Plays per month for each device family and each country.
 *
 * Scrobbles name no device (`Unknown`) and only Spotify records a country, so
 * those rows drop out of their lane rather than forming one. `ZZ` is the code
 * Spotify writes when it could not place the connection.
 */
export async function getPresenceByMonth(
    source: PlaySource,
    dateRange?: DateRange
): Promise<PresenceCell[]> {
    const sql = `
        SELECT 'device' AS kind, platform_clean AS lane, strftime(date, '%Y-%m') AS month,
               COUNT(*) AS plays
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ? AND platform_clean IS NOT NULL
          AND platform_clean <> 'Unknown'
        GROUP BY platform_clean, month
        UNION ALL
        SELECT 'country' AS kind, upper(country) AS lane, strftime(date, '%Y-%m') AS month,
               COUNT(*) AS plays
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ? AND country IS NOT NULL
          AND upper(country) NOT IN ('', 'ZZ')
        GROUP BY upper(country), month
        ORDER BY month
    `;
    return query<PresenceCell>(sql, [source, source]);
}

/** Each flag, counted over the rows that record it at all. */
export interface PlayFlags {
    shuffle: { known: number; on: number };
    offline: { known: number; on: number };
    incognito: { known: number; on: number };
}

export async function getPlayFlags(source: PlaySource, dateRange?: DateRange): Promise<PlayFlags> {
    const sql = `
        SELECT
            COUNT(shuffle) AS shuffle_known,
            COUNT(*) FILTER (WHERE shuffle) AS shuffle_on,
            COUNT(offline) AS offline_known,
            COUNT(*) FILTER (WHERE offline) AS offline_on,
            COUNT(incognito_mode) AS incognito_known,
            COUNT(*) FILTER (WHERE incognito_mode) AS incognito_on
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ?
    `;
    const [row] = await query<Record<`${keyof PlayFlags}${'Known' | 'On'}`, number>>(sql, [source]);
    const flag = (name: keyof PlayFlags) => ({ known: row[`${name}Known`], on: row[`${name}On`] });
    return { shuffle: flag('shuffle'), offline: flag('offline'), incognito: flag('incognito') };
}

/** One Spotify row, every column `plays` keeps of it. */
export interface StoredSpotifyRow {
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`, as the table stores it. */
    playedAt: string;
    msPlayed: number | null;
    platform: string | null;
    country: string | null;
    track: string | null;
    artist: string | null;
    album: string | null;
    trackUri: string | null;
    episodeName: string | null;
    episodeShowName: string | null;
    episodeUri: string | null;
    reasonStart: string | null;
    reasonEnd: string | null;
    shuffle: boolean | null;
    skipped: boolean | null;
    offline: boolean | null;
    incognitoMode: boolean | null;
    mediaType: 'track' | 'podcast';
}

/**
 * The Spotify row played at exactly this local time, or null when there is
 * none — a Deezer or Last.fm play at that second, say. `playedAt` is the string
 * `getAllConnectablePoints` carries, so the guide can show the very play its
 * constellation zooms in on.
 */
export async function getStoredSpotifyRow(playedAt: string): Promise<StoredSpotifyRow | null> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS played_at,
            CAST(ms_played AS BIGINT) AS ms_played,
            platform,
            country,
            track_name AS track,
            artist_name AS artist,
            album_name AS album,
            track_uri,
            episode_name,
            episode_show_name,
            episode_uri,
            reason_start,
            reason_end,
            shuffle,
            skipped,
            offline,
            incognito_mode,
            media_type
        FROM play_records
        WHERE source = 'spotify' AND CAST(timestamp AS VARCHAR) = ?
        LIMIT 1
    `;
    const [row] = await query<Omit<StoredSpotifyRow, 'mediaType'> & { mediaType: string | null }>(
        sql,
        [playedAt]
    );
    if (!row) return null;
    return { ...row, mediaType: row.mediaType === 'podcast' ? 'podcast' : 'track' };
}

export interface ListeningSummary {
    plays: number;
    /** Time listened, in minutes; null where no play has a length: scrobbles. */
    minutes: number | null;
    /** Distinct tracks, a title and its artist. */
    tracks: number;
    artists: number;
    /** Plays whose length the export did not record: Deezer's `-1`, every scrobble. */
    unknownLength: number;
    /** Distinct recordings by their ISRC, which only Deezer writes. */
    isrcs: number;
}

/** What one service's export added up to. */
export async function getListeningSummary(
    source: PlaySource,
    dateRange?: DateRange
): Promise<ListeningSummary> {
    const sql = `
        SELECT
            COUNT(*) AS plays,
            SUM(ms_played) / 60000.0 AS minutes,
            COUNT(DISTINCT ${trackKeySql()}) FILTER (WHERE track_name IS NOT NULL) AS tracks,
            COUNT(DISTINCT artist_name) AS artists,
            COUNT(*) FILTER (WHERE ms_played IS NULL) AS unknown_length,
            COUNT(DISTINCT isrc) AS isrcs
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ?
    `;
    const [row] = await query<ListeningSummary>(sql, [source]);
    return row;
}

export interface DayPlay {
    /** Local wall-clock time the play ended, `YYYY-MM-DD HH:MM:SS`, as stored. */
    playedAt: string;
    /** The same moment, in minutes after midnight. */
    endMinute: number;
    msPlayed: number | null;
    track: string | null;
    artist: string | null;
    reasonEnd: string | null;
    source: string;
}

/** Every play of one day on one service, in order. */
export async function getDayPlays(source: PlaySource, date: string): Promise<DayPlay[]> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS played_at,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS end_minute,
            CAST(ms_played AS BIGINT) AS ms_played,
            track_name AS track,
            artist_name AS artist,
            reason_end,
            source
        FROM play_records
        WHERE source = ? AND date = CAST(? AS DATE)
        ORDER BY timestamp
    `;
    return query<DayPlay>(sql, [source, date]);
}

/** One play of another service than Spotify, the columns its export has. */
export interface StoredPlay {
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`, as the table stores it. */
    playedAt: string;
    track: string | null;
    artist: string | null;
    album: string | null;
    isrc: string | null;
    ipAddr: string | null;
    msPlayed: number | null;
    platform: string | null;
    country: string | null;
    reasonEnd: string | null;
}

/**
 * The play of this service at exactly this local time, or null when there is
 * none. `playedAt` is the string `getDayPlays` carries, so the guide can show
 * the row of the play picked on its day.
 */
export async function getStoredPlay(
    source: PlaySource,
    playedAt: string
): Promise<StoredPlay | null> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS played_at,
            track_name AS track,
            artist_name AS artist,
            album_name AS album,
            isrc,
            ip_addr,
            CAST(ms_played AS BIGINT) AS ms_played,
            platform,
            country,
            reason_end
        FROM play_records
        WHERE source = ? AND CAST(timestamp AS VARCHAR) = ?
        LIMIT 1
    `;
    const [row] = await query<StoredPlay>(sql, [source, playedAt]);
    if (!row) return null;
    return row;
}

export interface TrackCount {
    track: string;
    artist: string | null;
    plays: number;
}

/** The tracks played most on one service, a title and its artist together. */
export async function getTopTracks(
    source: PlaySource,
    limit = 1,
    dateRange?: DateRange
): Promise<TrackCount[]> {
    const sql = `
        SELECT track_name AS track, artist_name AS artist, COUNT(*) AS plays
        FROM ${tableWithin('play_records', dateRange)}
        WHERE source = ? AND track_name IS NOT NULL
        GROUP BY track_name, artist_name
        ORDER BY plays DESC, track_name
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    return query<TrackCount>(sql, [source]);
}

export interface PlayPoint extends TimePoint {
    track: string | null;
    artist: string | null;
}

/** Every play as a dot, by day and time of day. */
export async function getPlayPoints(
    source: PlaySource,
    dateRange?: DateRange
): Promise<PlayPoint[]> {
    return query<PlayPoint>(
        `SELECT ${TIME_POINT_SQL}, track_name AS track, artist_name AS artist
         FROM ${tableWithin('play_records', dateRange)}
         WHERE source = ?
         ORDER BY timestamp`,
        [source]
    );
}

export interface ArtistMonth {
    name: string;
    /** First day of the month, `YYYY-MM-DD`. */
    month: string;
    /** In the unit of the measure it was asked for: minutes, or plays. */
    value: number;
}

/** What each month was worth to each artist. */
export async function getArtistMonths(
    source: PlaySource,
    measure: Measure,
    dateRange?: DateRange
): Promise<ArtistMonth[]> {
    return query<ArtistMonth>(
        `SELECT
            artist_name AS name,
            CAST(DATE_TRUNC('month', date)::DATE AS VARCHAR) AS month,
            ${measureSql(measure)} AS value
         FROM ${tableWithin('play_records', dateRange)}
         ${whereClause(['source = ?', 'artist_name IS NOT NULL', ...measureConditions(measure)])}
         GROUP BY ALL
         ORDER BY month, value DESC, name`,
        [source]
    );
}

/**
 * The days with a play, and what each was worth. A day without one is absent
 * rather than zero, so there are as many rows as days with music.
 */
export async function getListeningDays(
    source: PlaySource,
    measure: Measure,
    dateRange?: DateRange
): Promise<DayAmount[]> {
    return query<DayAmount>(
        `SELECT CAST(play_records.date AS VARCHAR) AS date, ${measureSql(measure)} AS value
         FROM ${tableWithin('play_records', dateRange)}
         ${whereClause(['source = ?', ...measureConditions(measure)])}
         GROUP BY play_records.date
         ORDER BY play_records.date`,
        [source]
    );
}

/** Every Monday 8am of the history in one cell, and so on round the week. */
export async function getListeningWeek(
    source: PlaySource,
    measure: Measure,
    dateRange?: DateRange
): Promise<WeekHourCell[]> {
    return query<WeekHourCell>(
        `SELECT
            DAYOFWEEK(timestamp) AS dow,
            HOUR(timestamp) AS hour,
            ${measureSql(measure)} AS value
         FROM ${tableWithin('play_records', dateRange)}
         ${whereClause(['source = ?', ...measureConditions(measure)])}
         GROUP BY ALL
         ORDER BY dow, hour`,
        [source]
    );
}

export interface DiscoveryCohort {
    /** First day of the listening month, `YYYY-MM-DD`. */
    month: string;
    /** First day of the month those tracks were first heard, `YYYY-MM-DD`. */
    cohort: string;
    plays: number;
}

/**
 * Plays per month, split by the month each track was first heard.
 *
 * Unlike recency, a track's cohort never changes, so a song discovered in 2018
 * keeps its colour: old discoveries settle at the bottom, fresh ones pile on
 * top. The first listen is the service's own, over its whole history rather
 * than the window shown, so cohorts hold still when the window moves.
 */
export async function getDiscoveryCohorts(
    source: PlaySource,
    dateRange?: DateRange
): Promise<DiscoveryCohort[]> {
    return query<DiscoveryCohort>(
        `WITH named AS (
            SELECT *, ${trackKeySql()} AS track_key
            FROM play_records
            WHERE source = $1 AND track_name IS NOT NULL
         ),
         dated AS (
            SELECT
                date,
                DATE_TRUNC('month', date)::DATE AS month,
                DATE_TRUNC('month', MIN(date) OVER (PARTITION BY track_key))::DATE AS cohort
            FROM named
         )
         SELECT
            CAST(month AS VARCHAR) AS month,
            CAST(cohort AS VARCHAR) AS cohort,
            COUNT(*) AS plays
         FROM ${tableWithin('dated', dateRange)}
         GROUP BY ALL
         ORDER BY month, cohort`,
        [source]
    );
}
