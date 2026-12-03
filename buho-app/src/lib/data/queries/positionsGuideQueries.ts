import { query } from '../db';
import type { SqlNumber, SqlText } from './common';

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

export async function getTimelineSummary(): Promise<TimelineSummary> {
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
        FROM location_segments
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
export async function getRandomPoint(): Promise<RandomPoint | null> {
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
        FROM positions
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
export async function getZoneHours(): Promise<ZoneHours[]> {
    const sql = `
        SELECT
            country,
            region,
            department,
            nearest_city AS city,
            CAST(SUM(duration_seconds) / 3600.0 AS DOUBLE) AS hours
        FROM positions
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
