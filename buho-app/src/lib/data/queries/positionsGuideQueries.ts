import { query } from '../db';
import { tableWithin, type DateRange, type DayAmount } from './common';

/**
 * The Timeline guide's questions: how many of each kind of entry the export
 * holds, and every point of one day.
 *
 * The summary reads `location_segments` rather than the `positions` view: it
 * describes the file as it arrived, and the view hides the Timeline points a
 * watch recorded better. The day reads the view, since it shows where you were.
 */

const TIMELINE = `source = 'google-timeline'`;
const VISIT = `${TIMELINE} AND segment_type = 'stationary'`;
const ACTIVITY = `${TIMELINE} AND segment_type = 'moving' AND activity_type IS NOT NULL`;
const PATH_POINT = `${TIMELINE} AND segment_type = 'moving' AND activity_type IS NULL`;

export interface TimelineSummary {
    visits: number;
    activities: number;
    pathPoints: number;
    firstDate: string | null;
    lastDate: string | null;
    /** Hours inside visits, and inside activities: the two kinds of time the file accounts for. */
    visitHours: number;
    activityHours: number;
    /** Distinct places among the visits. */
    places: number;
    /** Every source with rows in the table, Timeline or not, alphabetically. */
    sources: string[];
}

export async function getTimelineSummary(dateRange?: DateRange): Promise<TimelineSummary> {
    const sql = `
        SELECT
            COUNT(*) FILTER (WHERE ${VISIT}) AS visits,
            COUNT(*) FILTER (WHERE ${ACTIVITY}) AS activities,
            COUNT(*) FILTER (WHERE ${PATH_POINT}) AS path_points,
            CAST(MIN(date) FILTER (WHERE ${TIMELINE}) AS VARCHAR) AS first_date,
            CAST(MAX(date) FILTER (WHERE ${TIMELINE}) AS VARCHAR) AS last_date,
            COALESCE(SUM(duration_seconds) FILTER (WHERE ${VISIT}), 0) / 3600.0
                AS visit_hours,
            COALESCE(SUM(duration_seconds) FILTER (WHERE ${ACTIVITY}), 0) / 3600.0
                AS activity_hours,
            COUNT(DISTINCT place_id) FILTER (WHERE ${VISIT}) AS places,
            string_agg(DISTINCT source, ',') AS sources
        FROM ${tableWithin('location_segments', dateRange)}
    `;
    const [row] = await query<Omit<TimelineSummary, 'sources'> & { sources: string | null }>(sql);
    return { ...row, sources: (row.sources ?? '').split(',').filter(Boolean).sort() };
}

export interface DayPoint {
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`. */
    at: string;
    /** Minutes after midnight, on the same clock. */
    minute: number;
    lat: number;
    lon: number;
    /** Straight-line metres to the next point; null on the last one of a path. */
    meters: number | null;
    /** The town the point falls in, once attribution has filled it. */
    city: string | null;
}

/**
 * Every recorded position of one day, in order: the points of Timeline's paths
 * and a watch's fixes. Timeline's visits and activities are left out, since
 * they are Google's reading of the points rather than points.
 */
export async function getDayPoints(date: string): Promise<DayPoint[]> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS at,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            lat,
            lon,
            distance_meters AS meters,
            nearest_city AS city
        FROM positions
        WHERE date = CAST(? AS DATE)
          AND lat IS NOT NULL AND lon IS NOT NULL
          AND NOT (${TIMELINE} AND (segment_type = 'stationary' OR activity_type IS NOT NULL))
        ORDER BY timestamp
    `;
    return query<DayPoint>(sql, [date]);
}

export interface RandomPoint extends DayPoint {
    /** The day it belongs to, `YYYY-MM-DD`. */
    date: string;
}

/** One recorded position, drawn at random: a single line of the file. */
export async function getRandomPoint(dateRange?: DateRange): Promise<RandomPoint | null> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS at,
            CAST(date AS VARCHAR) AS date,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            lat,
            lon,
            distance_meters AS meters,
            nearest_city AS city
        FROM ${tableWithin('positions', dateRange)}
        WHERE lat IS NOT NULL AND lon IS NOT NULL
          AND NOT (${TIMELINE} AND (segment_type = 'stationary' OR activity_type IS NOT NULL))
        ORDER BY random()
        LIMIT 1
    `;
    const [row] = await query<RandomPoint>(sql);
    if (!row) return null;
    return row;
}

export interface ZoneHours {
    country: string;
    region: string | null;
    department: string | null;
    nearestCity: string | null;
    hours: number;
}

/**
 * Time spent in each zone, down to the town, once attribution has filled the
 * zone columns: the rows the treemap is built from.
 */
export async function getZoneHours(dateRange?: DateRange): Promise<ZoneHours[]> {
    const sql = `
        SELECT
            country,
            region,
            department,
            nearest_city,
            SUM(duration_seconds) / 3600.0 AS hours
        FROM ${tableWithin('positions', dateRange)}
        WHERE country IS NOT NULL AND country NOT IN ('', 'Unknown')
        GROUP BY country, region, department, nearest_city
        HAVING SUM(duration_seconds) > 0
    `;
    const rows = await query<Omit<ZoneHours, 'hours'> & { hours: number | null }>(sql);
    return rows.map((row) => ({ ...row, hours: row.hours ?? 0 }));
}

/* --- the recorded tracks: a watch's, Strava's, Arc's, Dawarich's -------------- */

/** The sources whose rows are recorded fixes, each with a guide of its own. */
export type TrackSource = 'garmin' | 'strava' | 'arc' | 'dawarich';

/**
 * Where one outing ends and the next begins: ten minutes without a fix, or a
 * change of activity. The table keeps fixes, not activities, so this is how a
 * run or a trip is found again.
 */
export const OUTING_GAP_MINUTES = 10;

/** Every fix of one source, numbered by the outing it belongs to. */
const outingsCte = (dateRange?: DateRange) => `
    fixes AS (
        SELECT
            timestamp, end_timestamp, date, activity_type, distance_meters, duration_seconds,
            heart_rate,
            lag(end_timestamp) OVER (ORDER BY timestamp) AS previous_end,
            lag(activity_type) OVER (ORDER BY timestamp) AS previous_type
        FROM ${tableWithin('location_segments', dateRange)}
        WHERE source = ? AND segment_type = 'moving'
    ),
    numbered AS (
        SELECT
            *,
            SUM(CASE
                WHEN previous_end IS NULL
                  OR timestamp > previous_end + INTERVAL ${OUTING_GAP_MINUTES} MINUTE
                  OR activity_type IS DISTINCT FROM previous_type
                THEN 1 ELSE 0 END)
                OVER (ORDER BY timestamp ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
                AS outing
        FROM fixes
    )
`;

export interface TrackSummary {
    /** Recorded fixes. */
    points: number;
    /** Arc's visits, or Dawarich's silences: one stationary row each. */
    visits: number;
    /** Distinct places among the visits. */
    places: number;
    outings: number;
    /** Days with a fix or a visit. */
    days: number;
    firstDate: string | null;
    lastDate: string | null;
    km: number;
    movingHours: number;
    /** Fixes that carry a heart rate, and an altitude. */
    withHeart: number;
    withAltitude: number;
}

/** What one source's tracks add up to. */
export async function getTrackSummary(
    source: TrackSource,
    dateRange?: DateRange
): Promise<TrackSummary> {
    const totals = `
        SELECT
            COUNT(*) FILTER (WHERE segment_type = 'moving') AS points,
            COUNT(*) FILTER (WHERE segment_type = 'stationary') AS visits,
            COUNT(DISTINCT place_id) FILTER (WHERE segment_type = 'stationary')
                AS places,
            COUNT(DISTINCT date) AS days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            COALESCE(SUM(distance_meters) FILTER (WHERE segment_type = 'moving'), 0) / 1000.0 AS km,
            COALESCE(SUM(duration_seconds) FILTER (WHERE segment_type = 'moving'), 0) / 3600.0 AS moving_hours,
            COUNT(heart_rate) AS with_heart,
            COUNT(altitude_m) AS with_altitude
        FROM ${tableWithin('location_segments', dateRange)}
        WHERE source = ?
    `;
    const outings = `
        WITH ${outingsCte(dateRange)}
        SELECT COUNT(DISTINCT outing) AS outings FROM numbered
    `;
    const [[row], [counted]] = await Promise.all([
        query<Omit<TrackSummary, 'outings'>>(totals, [source]),
        query<{ outings: number }>(outings, [source]),
    ]);
    return { ...row, outings: counted.outings };
}

export interface Outing {
    /** Local wall-clock times, `YYYY-MM-DD HH:MM:SS`. */
    start: string;
    end: string;
    date: string;
    sport: string | null;
    km: number;
    seconds: number;
    points: number;
    /** Mean heart rate, where the fixes carry one. */
    heart: number | null;
}

/** Every outing of one source, in order: a run of fixes with no long gap and one activity. */
export async function getOutings(source: TrackSource, dateRange?: DateRange): Promise<Outing[]> {
    const sql = `
        WITH ${outingsCte(dateRange)}
        SELECT
            CAST(MIN(timestamp) AS VARCHAR) AS start,
            CAST(MAX(end_timestamp) AS VARCHAR) AS "end",
            CAST(MIN(date) AS VARCHAR) AS date,
            ANY_VALUE(activity_type) AS sport,
            COALESCE(SUM(distance_meters), 0) / 1000.0 AS km,
            CAST(COALESCE(SUM(duration_seconds), 0) AS DOUBLE) AS seconds,
            COUNT(*) AS points,
            CAST(AVG(heart_rate) AS DOUBLE) AS heart
        FROM numbered
        GROUP BY outing
        ORDER BY start
    `;
    return query<Outing>(sql, [source]);
}

export interface TrackPoint extends DayPoint {
    /** How long the row lasts: until the next fix, or the whole visit. */
    seconds: number;
    kmh: number | null;
    heart: number | null;
    altitude: number | null;
    /** Where the phone stayed, not a fix along the way. */
    stationary: boolean;
}

/** Every row of one source on one day, in order: its fixes and its visits. */
export async function getTrackDayPoints(source: TrackSource, date: string): Promise<TrackPoint[]> {
    const sql = `
        SELECT
            CAST(timestamp AS VARCHAR) AS at,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            lat,
            lon,
            distance_meters AS meters,
            CAST(COALESCE(duration_seconds, 0) AS DOUBLE) AS seconds,
            speed_kmh AS kmh,
            heart_rate AS heart,
            altitude_m AS altitude,
            segment_type = 'stationary' AS stationary
        FROM location_segments
        WHERE source = ? AND date = CAST(? AS DATE) AND lat IS NOT NULL AND lon IS NOT NULL
        ORDER BY timestamp
    `;
    const rows = await query<
        Omit<TrackPoint, 'city' | 'stationary'> & { stationary: boolean | null }
    >(sql, [source, date]);
    return rows.map((row) => ({ ...row, city: null, stationary: Boolean(row.stationary) }));
}

/** Kilometres per day, for the day picker and the year strips. */
export async function getTrackDays(source: TrackSource): Promise<DayAmount[]> {
    const sql = `
        SELECT
            CAST(date AS VARCHAR) AS date,
            COALESCE(SUM(distance_meters), 0) / 1000.0 AS value
        FROM location_segments
        WHERE source = ?
        GROUP BY date
        ORDER BY date
    `;
    return query<DayAmount>(sql, [source]);
}
