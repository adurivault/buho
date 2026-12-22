import { query } from '../db';
import { trackKeySql } from '../sql/trackKey';
import { measureConditions, measureSql, type Measure } from '../sql/measure';
import { tableWithin, whereClause, type DateRange } from './common';

/**
 * Artists, tracks and days measured every which way, for the scatter plots
 * whose axes the reader picks.
 */

/**
 * The plays an analysis reads: the ones with a duration, a title and an artist.
 *
 * A blank reason is no reason, so it is NULL here, like the flags a service
 * never recorded.
 */
const factsCte = (dateRange?: DateRange) => `
    facts AS (
        SELECT
            date,
            timestamp,
            ms_played,
            artist_name AS artist,
            track_name AS track,
            ${trackKeySql()} AS track_key,
            shuffle,
            skipped,
            NULLIF(TRIM(reason_start), '') IN ('clickrow', 'playbtn', 'fwdbtn', 'backbtn')
                AS picked,
            NULLIF(TRIM(reason_end), '') IN ('fwdbtn', 'backbtn', 'endplay') AS stopped,
            hour(timestamp) >= 19 OR hour(timestamp) <= 5 AS evening,
            COUNT(*) OVER (PARTITION BY track_key, date) AS same_day_plays,
            COUNT(*) OVER (PARTITION BY artist_name) AS artist_plays
        FROM ${tableWithin('plays', dateRange)}
        WHERE ms_played IS NOT NULL
          AND NULLIF(artist_name, '') IS NOT NULL
          AND NULLIF(track_name, '') IS NOT NULL
    )
`;

/**
 * The share of a group's plays a flag is true for, as a percentage.
 *
 * AVG skips the NULLs, so each rate is over the plays whose service recorded
 * the flag: a Deezer play is not a play that wasn't skipped, and a group of
 * nothing but Deezer plays has no rate at all.
 */
const rateSql = (flag: string) => `round(100 * AVG(CAST(${flag} AS INTEGER)), 1)`;

const MINUTES_SQL = 'SUM(ms_played) / 60000.0';
/** Days between a group's last play and the last play there is. */
const RECENCY_SQL = `
    round(((SELECT epoch(MAX(timestamp)) FROM facts) - epoch(MAX(timestamp))) / 86400.0, 1)`;
const REPEAT_SQL = 'round(COUNT(*) / COUNT(DISTINCT track_key), 3)';

export interface ArtistAnalysis {
    artist: string;
    totalMinutes: number;
    playCount: number;
    uniqueTracks: number;
    activeDays: number;
    intentionalStopRate: number | null;
    intentionalStartRate: number | null;
    shuffleRate: number | null;
    skipRate: number | null;
    eveningRate: number;
    meanListenDateEpochMs: number;
    /** Standard deviation of the days it was played on. */
    listenDateSpreadDays: number;
    recencyDays: number;
    repeatIntensity: number;
}

/** Below this, an artist's rates say more about chance than about the artist. */
const MIN_ARTIST_PLAYS = 20;

/** The artists played at least {@link MIN_ARTIST_PLAYS} times, longest listened first. */
export async function getArtistAnalysis(dateRange?: DateRange): Promise<ArtistAnalysis[]> {
    return query<ArtistAnalysis>(`
        WITH ${factsCte(dateRange)}
        SELECT
            artist,
            ${MINUTES_SQL} AS total_minutes,
            COUNT(*) AS play_count,
            COUNT(DISTINCT track_key) AS unique_tracks,
            COUNT(DISTINCT date) AS active_days,
            ${rateSql('stopped')} AS intentional_stop_rate,
            ${rateSql('picked')} AS intentional_start_rate,
            ${rateSql('shuffle')} AS shuffle_rate,
            ${rateSql('skipped')} AS skip_rate,
            ${rateSql('evening')} AS evening_rate,
            round(AVG(epoch(timestamp)) * 1000) AS mean_listen_date_epoch_ms,
            round(STDDEV_POP(epoch(timestamp) / 86400.0), 1) AS listen_date_spread_days,
            ${RECENCY_SQL} AS recency_days,
            ${REPEAT_SQL} AS repeat_intensity
        FROM facts
        GROUP BY artist
        HAVING COUNT(*) >= ${MIN_ARTIST_PLAYS}
        ORDER BY total_minutes DESC, artist
        LIMIT 1000
    `);
}

export interface TrackAnalysis {
    artist: string;
    track: string;
    playCount: number;
    totalMinutes: number;
    activeDays: number;
    intentionalityRate: number | null;
    skipRate: number | null;
    recencyDays: number;
    maxSameDayPlays: number;
    /** Its share of its artist's plays. */
    artistPrevalenceRate: number;
}

/** The tracks played most. */
export async function getTrackAnalysis(dateRange?: DateRange): Promise<TrackAnalysis[]> {
    return query<TrackAnalysis>(`
        WITH ${factsCte(dateRange)}
        SELECT
            MAX(artist) AS artist,
            MAX(track) AS track,
            COUNT(*) AS play_count,
            ${MINUTES_SQL} AS total_minutes,
            COUNT(DISTINCT date) AS active_days,
            ${rateSql('picked')} AS intentionality_rate,
            ${rateSql('skipped')} AS skip_rate,
            ${RECENCY_SQL} AS recency_days,
            MAX(same_day_plays) AS max_same_day_plays,
            round(100 * COUNT(*) / MAX(artist_plays), 1) AS artist_prevalence_rate
        FROM facts
        GROUP BY track_key
        ORDER BY play_count DESC, total_minutes DESC, track_key
        LIMIT 6000
    `);
}

export interface DayAnalysis {
    /** `YYYY-MM-DD`. */
    date: string;
    dateEpochMs: number;
    playCount: number;
    totalMinutes: number;
    uniqueArtists: number;
    uniqueTracks: number;
    maxSameTrackPlays: number;
    shuffleRate: number | null;
    intentionalStopRate: number | null;
    intentionalStartRate: number | null;
    skipRate: number | null;
    eveningRate: number;
    meanListenHour: number;
    repeatIntensity: number;
}

/** Every day something played, in order. */
export async function getDayAnalysis(dateRange?: DateRange): Promise<DayAnalysis[]> {
    return query<DayAnalysis>(`
        WITH ${factsCte(dateRange)}
        SELECT
            CAST(facts.date AS VARCHAR) AS date,
            epoch_ms(facts.date::TIMESTAMP) AS date_epoch_ms,
            COUNT(*) AS play_count,
            ${MINUTES_SQL} AS total_minutes,
            COUNT(DISTINCT artist) AS unique_artists,
            COUNT(DISTINCT track_key) AS unique_tracks,
            MAX(same_day_plays) AS max_same_track_plays,
            ${rateSql('shuffle')} AS shuffle_rate,
            ${rateSql('stopped')} AS intentional_stop_rate,
            ${rateSql('picked')} AS intentional_start_rate,
            ${rateSql('skipped')} AS skip_rate,
            ${rateSql('evening')} AS evening_rate,
            round(AVG(hour(timestamp)), 2) AS mean_listen_hour,
            ${REPEAT_SQL} AS repeat_intensity
        FROM facts
        GROUP BY facts.date
        ORDER BY facts.date
    `);
}

export interface TrackMonth {
    track: string;
    artist: string;
    /** First day of the month, `YYYY-MM-DD`. */
    month: string;
    /** In the unit of the measure it was asked for: minutes, or plays. */
    value: number;
}

/** What each month was worth to each track, for the race. */
export async function getTrackMonths(
    measure: Measure,
    dateRange?: DateRange
): Promise<TrackMonth[]> {
    return query<TrackMonth>(`
        SELECT
            track_name AS track,
            artist_name AS artist,
            CAST(DATE_TRUNC('month', date)::DATE AS VARCHAR) AS month,
            ${measureSql(measure)} AS value
        FROM ${tableWithin('plays', dateRange)}
        ${whereClause(['track_name IS NOT NULL', 'artist_name IS NOT NULL', ...measureConditions(measure)])}
        GROUP BY ALL
        ORDER BY month, value DESC, track, artist
    `);
}
