import { query } from '../db';
import type { PlaySource } from '#lib/types/play.ts';
import { trackKeySql } from '../sql/trackKey';
import { tableWithin, type DateRange, type SqlNumber, type SqlText } from './common';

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
            CAST(COUNT(*) AS INTEGER) AS plays,
            CAST(SUM(ms_played) / 60000.0 AS DOUBLE) AS minutes
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ? AND ms_played IS NOT NULL AND ms_played >= 0
        GROUP BY 1
        ORDER BY 1
    `;
    try {
        const rows = await query<{ bin: SqlNumber; plays: SqlNumber; minutes: SqlNumber }>(sql, [
            source,
        ]);
        return rows.map((row) => ({
            bin: Number(row.bin),
            plays: Number(row.plays ?? 0),
            minutes: Number(row.minutes ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching play lengths:', error);
        return [];
    }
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
        SELECT 'start' AS side, reason_start AS reason, CAST(COUNT(*) AS INTEGER) AS plays
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ? AND reason_start IS NOT NULL AND reason_start <> ''
        GROUP BY reason_start
        UNION ALL
        SELECT 'end' AS side, reason_end AS reason, CAST(COUNT(*) AS INTEGER) AS plays
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ? AND reason_end IS NOT NULL AND reason_end <> ''
        GROUP BY reason_end
        ORDER BY plays DESC, reason
    `;
    try {
        const rows = await query<{ side: string; reason: string; plays: SqlNumber }>(sql, [
            source,
            source,
        ]);
        const pick = (side: string) =>
            rows
                .filter((row) => row.side === side)
                .map((row) => ({ reason: row.reason, plays: Number(row.plays ?? 0) }));
        return { start: pick('start'), end: pick('end') };
    } catch (error) {
        console.error('Error fetching play reasons:', error);
        return { start: [], end: [] };
    }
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
               CAST(COUNT(*) AS INTEGER) AS plays
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ? AND date IS NOT NULL AND platform_clean IS NOT NULL
          AND platform_clean <> 'Unknown'
        GROUP BY platform_clean, month
        UNION ALL
        SELECT 'country' AS kind, upper(country) AS lane, strftime(date, '%Y-%m') AS month,
               CAST(COUNT(*) AS INTEGER) AS plays
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ? AND date IS NOT NULL AND country IS NOT NULL
          AND upper(country) NOT IN ('', 'ZZ')
        GROUP BY upper(country), month
        ORDER BY month
    `;
    try {
        const rows = await query<{
            kind: PresenceKind;
            lane: string;
            month: string;
            plays: SqlNumber;
        }>(sql, [source, source]);
        return rows.map((row) => ({
            kind: row.kind,
            lane: row.lane,
            month: row.month,
            plays: Number(row.plays ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching devices and countries:', error);
        return [];
    }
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
            CAST(COUNT(shuffle) AS INTEGER) AS shuffle_known,
            CAST(COUNT(*) FILTER (WHERE shuffle) AS INTEGER) AS shuffle_on,
            CAST(COUNT(offline) AS INTEGER) AS offline_known,
            CAST(COUNT(*) FILTER (WHERE offline) AS INTEGER) AS offline_on,
            CAST(COUNT(incognito_mode) AS INTEGER) AS incognito_known,
            CAST(COUNT(*) FILTER (WHERE incognito_mode) AS INTEGER) AS incognito_on
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ?
    `;
    const none = { known: 0, on: 0 };
    try {
        const [row] = await query<Record<string, SqlNumber>>(sql, [source]);
        if (!row) return { shuffle: none, offline: none, incognito: none };
        const flag = (name: string) => ({
            known: Number(row[`${name}Known`] ?? 0),
            on: Number(row[`${name}On`] ?? 0),
        });
        return { shuffle: flag('shuffle'), offline: flag('offline'), incognito: flag('incognito') };
    } catch (error) {
        console.error('Error fetching play flags:', error);
        return { shuffle: none, offline: none, incognito: none };
    }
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
        FROM plays
        WHERE source = 'spotify' AND CAST(timestamp AS VARCHAR) = ?
        LIMIT 1
    `;
    try {
        const [row] = await query<{
            playedAt: string;
            msPlayed: SqlNumber;
            platform: SqlText;
            country: SqlText;
            track: SqlText;
            artist: SqlText;
            album: SqlText;
            trackUri: SqlText;
            episodeName: SqlText;
            episodeShowName: SqlText;
            episodeUri: SqlText;
            reasonStart: SqlText;
            reasonEnd: SqlText;
            shuffle: boolean | null;
            skipped: boolean | null;
            offline: boolean | null;
            incognitoMode: boolean | null;
            mediaType: SqlText;
        }>(sql, [playedAt]);
        if (!row) return null;
        return {
            playedAt: row.playedAt,
            msPlayed: row.msPlayed == null ? null : Number(row.msPlayed),
            platform: row.platform ?? null,
            country: row.country ?? null,
            track: row.track ?? null,
            artist: row.artist ?? null,
            album: row.album ?? null,
            trackUri: row.trackUri ?? null,
            episodeName: row.episodeName ?? null,
            episodeShowName: row.episodeShowName ?? null,
            episodeUri: row.episodeUri ?? null,
            reasonStart: row.reasonStart ?? null,
            reasonEnd: row.reasonEnd ?? null,
            shuffle: row.shuffle ?? null,
            skipped: row.skipped ?? null,
            offline: row.offline ?? null,
            incognitoMode: row.incognitoMode ?? null,
            mediaType: row.mediaType === 'podcast' ? 'podcast' : 'track',
        };
    } catch (error) {
        console.error('Error fetching the stored row:', error);
        return null;
    }
}

export interface ListeningSummary {
    plays: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Days with at least one play. */
    days: number;
    /** Plays whose length the export did not record: Deezer's `-1`, every scrobble. */
    unknownLength: number;
    /** Distinct recordings by their ISRC, which only Deezer writes. */
    isrcs: number;
    /** Distinct tracks, a title and its artist. */
    tracks: number;
}

/** What one service's export added up to. */
export async function getListeningSummary(
    source: PlaySource,
    dateRange?: DateRange
): Promise<ListeningSummary> {
    const sql = `
        SELECT
            CAST(COUNT(*) AS INTEGER) AS plays,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(COUNT(*) FILTER (WHERE ms_played IS NULL) AS INTEGER) AS unknown_length,
            CAST(COUNT(DISTINCT isrc) AS INTEGER) AS isrcs,
            CAST(COUNT(DISTINCT ${trackKeySql()}) FILTER (WHERE track_name IS NOT NULL) AS INTEGER) AS tracks
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ?
    `;
    const empty: ListeningSummary = {
        plays: 0,
        firstDate: null,
        lastDate: null,
        days: 0,
        unknownLength: 0,
        isrcs: 0,
        tracks: 0,
    };
    try {
        const [row] = await query<{
            plays: SqlNumber;
            firstDate: SqlText;
            lastDate: SqlText;
            days: SqlNumber;
            unknownLength: SqlNumber;
            isrcs: SqlNumber;
            tracks: SqlNumber;
        }>(sql, [source]);
        if (!row) return empty;
        return {
            plays: Number(row.plays ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            days: Number(row.days ?? 0),
            unknownLength: Number(row.unknownLength ?? 0),
            isrcs: Number(row.isrcs ?? 0),
            tracks: Number(row.tracks ?? 0),
        };
    } catch (error) {
        console.error('Error fetching the listening summary:', error);
        return empty;
    }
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
        FROM plays
        WHERE source = ? AND date = CAST(? AS DATE)
        ORDER BY timestamp
    `;
    try {
        const rows = await query<{
            playedAt: string;
            endMinute: SqlNumber;
            msPlayed: SqlNumber;
            track: SqlText;
            artist: SqlText;
            reasonEnd: SqlText;
            source: string;
        }>(sql, [source, date]);
        return rows.map((row) => ({
            playedAt: row.playedAt,
            endMinute: Number(row.endMinute ?? 0),
            msPlayed: row.msPlayed == null ? null : Number(row.msPlayed),
            track: row.track ?? null,
            artist: row.artist ?? null,
            reasonEnd: row.reasonEnd ?? null,
            source: row.source,
        }));
    } catch (error) {
        console.error('Error fetching the day plays:', error);
        return [];
    }
}

/** One Deezer or Last.fm play, the columns its export has. */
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
            platform
        FROM plays
        WHERE source = ? AND CAST(timestamp AS VARCHAR) = ?
        LIMIT 1
    `;
    try {
        const [row] = await query<{
            playedAt: string;
            track: SqlText;
            artist: SqlText;
            album: SqlText;
            isrc: SqlText;
            ipAddr: SqlText;
            msPlayed: SqlNumber;
            platform: SqlText;
        }>(sql, [source, playedAt]);
        if (!row) return null;
        return {
            playedAt: row.playedAt,
            track: row.track ?? null,
            artist: row.artist ?? null,
            album: row.album ?? null,
            isrc: row.isrc ?? null,
            ipAddr: row.ipAddr ?? null,
            msPlayed: row.msPlayed == null ? null : Number(row.msPlayed),
            platform: row.platform ?? null,
        };
    } catch (error) {
        console.error('Error fetching the stored play:', error);
        return null;
    }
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
        SELECT track_name AS track, artist_name AS artist, CAST(COUNT(*) AS INTEGER) AS plays
        FROM ${tableWithin('plays', dateRange)}
        WHERE source = ? AND track_name IS NOT NULL
        GROUP BY track_name, artist_name
        ORDER BY plays DESC, track_name
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    try {
        const rows = await query<{ track: string; artist: SqlText; plays: SqlNumber }>(sql, [
            source,
        ]);
        return rows.map((row) => ({
            track: row.track,
            artist: row.artist ?? null,
            plays: Number(row.plays ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the top tracks:', error);
        return [];
    }
}

/** Plays per service, for the guides' picker and for which guide opens first. */
export async function getPlaysBySource(): Promise<Array<{ source: string; rows: number }>> {
    const sql = `
        SELECT source, CAST(COUNT(*) AS INTEGER) AS rows
        FROM plays
        GROUP BY source
    `;
    try {
        const rows = await query<{ source: string; rows: SqlNumber }>(sql);
        return rows.map((row) => ({ source: row.source, rows: Number(row.rows ?? 0) }));
    } catch (error) {
        console.error('Error counting the plays by service:', error);
        return [];
    }
}
