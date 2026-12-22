import { query } from '../db';
import { tableWithin, type DateRange, type SqlNumber, type SqlText } from './common';
import { SPEED_GLITCH_KMH, SPEED_MAX_KMH, type SpeedDistribution } from './positionsQueries';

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
            CAST(COUNT(*) FILTER (WHERE ${VISIT}) AS INTEGER) AS visits,
            CAST(COUNT(*) FILTER (WHERE ${ACTIVITY}) AS INTEGER) AS activities,
            CAST(COUNT(*) FILTER (WHERE ${PATH_POINT}) AS INTEGER) AS path_points,
            CAST(MIN(date) FILTER (WHERE ${TIMELINE}) AS VARCHAR) AS first_date,
            CAST(MAX(date) FILTER (WHERE ${TIMELINE}) AS VARCHAR) AS last_date,
            CAST(COALESCE(SUM(duration_seconds) FILTER (WHERE ${VISIT}), 0) / 3600.0 AS DOUBLE)
                AS visit_hours,
            CAST(COALESCE(SUM(duration_seconds) FILTER (WHERE ${ACTIVITY}), 0) / 3600.0 AS DOUBLE)
                AS activity_hours,
            CAST(COUNT(DISTINCT place_id) FILTER (WHERE ${VISIT}) AS INTEGER) AS places,
            string_agg(DISTINCT source, ',') AS sources
        FROM ${tableWithin('location_segments', dateRange)}
    `;
    const empty: TimelineSummary = {
        visits: 0,
        activities: 0,
        pathPoints: 0,
        firstDate: null,
        lastDate: null,
        visitHours: 0,
        activityHours: 0,
        places: 0,
        sources: [],
    };
    try {
        const [row] = await query<{
            visits: SqlNumber;
            activities: SqlNumber;
            pathPoints: SqlNumber;
            firstDate: SqlText;
            lastDate: SqlText;
            visitHours: SqlNumber;
            activityHours: SqlNumber;
            places: SqlNumber;
            sources: SqlText;
        }>(sql);
        if (!row) return empty;
        return {
            visits: Number(row.visits ?? 0),
            activities: Number(row.activities ?? 0),
            pathPoints: Number(row.pathPoints ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            visitHours: Number(row.visitHours ?? 0),
            activityHours: Number(row.activityHours ?? 0),
            places: Number(row.places ?? 0),
            sources: (row.sources ?? '').split(',').filter(Boolean).sort(),
        };
    } catch (error) {
        console.error('Error fetching the Timeline summary:', error);
        return empty;
    }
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
    try {
        const rows = await query<{
            at: string;
            minute: SqlNumber;
            lat: SqlNumber;
            lon: SqlNumber;
            meters: SqlNumber;
            city: SqlText;
        }>(sql, [date]);
        return rows.map((row) => ({
            at: row.at,
            minute: Number(row.minute ?? 0),
            lat: Number(row.lat),
            lon: Number(row.lon),
            meters: row.meters == null ? null : Number(row.meters),
            city: row.city ?? null,
        }));
    } catch (error) {
        console.error('Error fetching the day points:', error);
        return [];
    }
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
    try {
        const [row] = await query<{
            at: string;
            date: string;
            minute: SqlNumber;
            lat: SqlNumber;
            lon: SqlNumber;
            meters: SqlNumber;
            city: SqlText;
        }>(sql);
        if (!row) return null;
        return {
            at: row.at,
            date: row.date,
            minute: Number(row.minute ?? 0),
            lat: Number(row.lat),
            lon: Number(row.lon),
            meters: row.meters == null ? null : Number(row.meters),
            city: row.city ?? null,
        };
    } catch (error) {
        console.error('Error drawing a point:', error);
        return null;
    }
}

export interface ZoneHours {
    country: string;
    region: string | null;
    department: string | null;
    city: string | null;
    hours: number;
}

/**
 * Time spent in each zone, down to the town, once attribution has filled the
 * zone columns: the rows the sunburst is built from.
 */
export async function getZoneHours(dateRange?: DateRange): Promise<ZoneHours[]> {
    const sql = `
        SELECT
            country,
            region,
            department,
            nearest_city AS city,
            CAST(SUM(duration_seconds) / 3600.0 AS DOUBLE) AS hours
        FROM ${tableWithin('positions', dateRange)}
        WHERE country IS NOT NULL AND country NOT IN ('', 'Unknown')
        GROUP BY country, region, department, nearest_city
        HAVING SUM(duration_seconds) > 0
    `;
    try {
        const rows = await query<{
            country: string;
            region: SqlText;
            department: SqlText;
            city: SqlText;
            hours: SqlNumber;
        }>(sql);
        return rows.map((row) => ({
            country: row.country,
            region: row.region ?? null,
            department: row.department ?? null,
            city: row.city ?? null,
            hours: Number(row.hours ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the time per zone:', error);
        return [];
    }
}

/* --- the recorded tracks: a watch's, Strava's, Arc's -------------------------- */

/** The sources whose rows are recorded fixes, each with a guide of its own. */
export type TrackSource = 'garmin' | 'strava' | 'arc';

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
    /** Arc's visits: one stationary row each. */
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

const EMPTY_TRACKS: TrackSummary = {
    points: 0,
    visits: 0,
    places: 0,
    outings: 0,
    days: 0,
    firstDate: null,
    lastDate: null,
    km: 0,
    movingHours: 0,
    withHeart: 0,
    withAltitude: 0,
};

/** What one source's tracks add up to. */
export async function getTrackSummary(
    source: TrackSource,
    dateRange?: DateRange
): Promise<TrackSummary> {
    const totals = `
        SELECT
            CAST(COUNT(*) FILTER (WHERE segment_type = 'moving') AS INTEGER) AS points,
            CAST(COUNT(*) FILTER (WHERE segment_type = 'stationary') AS INTEGER) AS visits,
            CAST(COUNT(DISTINCT place_id) FILTER (WHERE segment_type = 'stationary') AS INTEGER)
                AS places,
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COALESCE(SUM(distance_meters) FILTER (WHERE segment_type = 'moving'), 0) / 1000.0
                AS DOUBLE) AS km,
            CAST(COALESCE(SUM(duration_seconds) FILTER (WHERE segment_type = 'moving'), 0) / 3600.0
                AS DOUBLE) AS moving_hours,
            CAST(COUNT(heart_rate) AS INTEGER) AS with_heart,
            CAST(COUNT(altitude_m) AS INTEGER) AS with_altitude
        FROM ${tableWithin('location_segments', dateRange)}
        WHERE source = ?
    `;
    const outings = `
        WITH ${outingsCte(dateRange)}
        SELECT CAST(COUNT(DISTINCT outing) AS INTEGER) AS outings FROM numbered
    `;
    try {
        const [[row], [counted]] = await Promise.all([
            query<{
                points: SqlNumber;
                visits: SqlNumber;
                places: SqlNumber;
                days: SqlNumber;
                firstDate: SqlText;
                lastDate: SqlText;
                km: SqlNumber;
                movingHours: SqlNumber;
                withHeart: SqlNumber;
                withAltitude: SqlNumber;
            }>(totals, [source]),
            query<{ outings: SqlNumber }>(outings, [source]),
        ]);
        if (!row) return EMPTY_TRACKS;
        return {
            points: Number(row.points ?? 0),
            visits: Number(row.visits ?? 0),
            places: Number(row.places ?? 0),
            outings: Number(counted?.outings ?? 0),
            days: Number(row.days ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            km: Number(row.km ?? 0),
            movingHours: Number(row.movingHours ?? 0),
            withHeart: Number(row.withHeart ?? 0),
            withAltitude: Number(row.withAltitude ?? 0),
        };
    } catch (error) {
        console.error('Error fetching the track summary:', error);
        return EMPTY_TRACKS;
    }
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
            CAST(COALESCE(SUM(distance_meters), 0) / 1000.0 AS DOUBLE) AS km,
            CAST(COALESCE(SUM(duration_seconds), 0) AS DOUBLE) AS seconds,
            CAST(COUNT(*) AS INTEGER) AS points,
            CAST(AVG(heart_rate) AS DOUBLE) AS heart
        FROM numbered
        GROUP BY outing
        ORDER BY start
    `;
    try {
        const rows = await query<{
            start: string;
            end: string;
            date: string;
            sport: SqlText;
            km: SqlNumber;
            seconds: SqlNumber;
            points: SqlNumber;
            heart: SqlNumber;
        }>(sql, [source]);
        return rows.map((row) => ({
            start: row.start,
            end: row.end,
            date: row.date,
            sport: row.sport ?? null,
            km: Number(row.km ?? 0),
            seconds: Number(row.seconds ?? 0),
            points: Number(row.points ?? 0),
            heart: row.heart == null ? null : Number(row.heart),
        }));
    } catch (error) {
        console.error('Error fetching the outings:', error);
        return [];
    }
}

export interface TrackPoint extends DayPoint {
    /** How long the row lasts: until the next fix, or the whole visit. */
    seconds: number;
    kmh: number | null;
    heart: number | null;
    altitude: number | null;
    /** An Arc visit: where the phone stayed, not a fix along the way. */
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
    try {
        const rows = await query<{
            at: string;
            minute: SqlNumber;
            lat: SqlNumber;
            lon: SqlNumber;
            meters: SqlNumber;
            seconds: SqlNumber;
            kmh: SqlNumber;
            heart: SqlNumber;
            altitude: SqlNumber;
            stationary: boolean | null;
        }>(sql, [source, date]);
        return rows.map((row) => ({
            at: row.at,
            minute: Number(row.minute ?? 0),
            lat: Number(row.lat),
            lon: Number(row.lon),
            meters: row.meters == null ? null : Number(row.meters),
            city: null,
            seconds: Number(row.seconds ?? 0),
            kmh: row.kmh == null ? null : Number(row.kmh),
            heart: row.heart == null ? null : Number(row.heart),
            altitude: row.altitude == null ? null : Number(row.altitude),
            stationary: Boolean(row.stationary),
        }));
    } catch (error) {
        console.error('Error fetching the day of fixes:', error);
        return [];
    }
}

/** Kilometres and fixes per day, for the day picker and the year strips. */
export async function getTrackDays(
    source: TrackSource
): Promise<Array<{ date: string; km: number; points: number }>> {
    const sql = `
        SELECT
            CAST(date AS VARCHAR) AS date,
            CAST(COALESCE(SUM(distance_meters), 0) / 1000.0 AS DOUBLE) AS km,
            CAST(COUNT(*) AS INTEGER) AS points
        FROM location_segments
        WHERE source = ? AND date IS NOT NULL
        GROUP BY date
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; km: SqlNumber; points: SqlNumber }>(sql, [source]);
        return rows.map((row) => ({
            date: row.date,
            km: Number(row.km ?? 0),
            points: Number(row.points ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the days of fixes:', error);
        return [];
    }
}

/**
 * One source's fixes by speed, in 1 km/h steps, as the Explorer's
 * distribution counts them: the fastest fold into the last step, the
 * impossible ones are left out as GPS noise.
 */
export async function getTrackSpeeds(
    source: TrackSource,
    dateRange?: DateRange
): Promise<SpeedDistribution | null> {
    const moving = `
        moving AS (
            SELECT speed_kmh AS kmh
            FROM ${tableWithin('location_segments', dateRange)}
            WHERE source = ? AND speed_kmh IS NOT NULL
              AND speed_kmh >= 0 AND speed_kmh <= ${SPEED_GLITCH_KMH}
        )
    `;
    try {
        const [rows, [stats]] = await Promise.all([
            query<{ bin: SqlNumber; count: SqlNumber }>(
                `WITH ${moving}
                 SELECT CAST(LEAST(FLOOR(kmh), ${SPEED_MAX_KMH}) AS INTEGER) AS bin,
                        CAST(COUNT(*) AS INTEGER) AS count
                 FROM moving GROUP BY bin ORDER BY bin`,
                [source]
            ),
            query<{ medianKmh: SqlNumber; total: SqlNumber }>(
                `WITH ${moving}
                 SELECT median(kmh) AS median_kmh, CAST(COUNT(*) AS INTEGER) AS total FROM moving`,
                [source]
            ),
        ]);
        const bins = new Array<number>(SPEED_MAX_KMH + 1).fill(0);
        for (const row of rows) {
            const index = Number(row.bin);
            if (index >= 0 && index <= SPEED_MAX_KMH) bins[index] = Number(row.count ?? 0);
        }
        return {
            bins,
            maxKmh: SPEED_MAX_KMH,
            medianKmh: Number(stats?.medianKmh ?? 0),
            totalLegs: Number(stats?.total ?? 0),
        };
    } catch (error) {
        console.error('Error fetching the speeds of fixes:', error);
        return null;
    }
}

/** Rows per source, for the guides' picker and for which guide opens first. */
export async function getSegmentsBySource(): Promise<Array<{ source: string; rows: number }>> {
    const sql = `
        SELECT source, CAST(COUNT(*) AS INTEGER) AS rows
        FROM location_segments
        GROUP BY source
    `;
    try {
        const rows = await query<{ source: string; rows: SqlNumber }>(sql);
        return rows.map((row) => ({ source: row.source, rows: Number(row.rows ?? 0) }));
    } catch (error) {
        console.error('Error counting the positions by source:', error);
        return [];
    }
}
