import type { DayRow } from '../geo/daysDataset';
import type { LocationSource } from '#lib/types/positions.ts';
import { EXPLORER_POINT_SQL, facetSql, type ExplorerPoint } from './points';
import { tableWithin, type DateRange } from './common';
import { query, queryColumnar } from '../db';
import {
    IS_CONTINUOUS_SOURCE_SQL,
    isContinuousSource,
    positionRankSql,
} from '../sources/recorders';

// Coarse km/h buckets for the explore Speed dimension pie. Values above the
// glitch threshold and NULLs (stationary / unresolved) collapse to 'Unknown'.
// The pie sorts them by magnitude.
const SPEED_BUCKET_SQL = `
    CASE
        WHEN speed_kmh IS NULL OR speed_kmh > 400 THEN 'Unknown'
        WHEN speed_kmh < 1 THEN '0'
        WHEN speed_kmh < 5 THEN '1–5'
        WHEN speed_kmh < 15 THEN '5–15'
        WHEN speed_kmh < 30 THEN '15–30'
        WHEN speed_kmh < 50 THEN '30–50'
        WHEN speed_kmh < 90 THEN '50–90'
        WHEN speed_kmh < 130 THEN '90–130'
        ELSE '130+'
    END
`;

// 8-point compass heading for the explore Direction dimension pie. NULL azimuth
// (stationary / single-point legs) collapses to 'Unknown'.
const AZIMUTH_BUCKET_SQL = `
    CASE
        WHEN azimuth_degrees IS NULL THEN 'Unknown'
        WHEN azimuth_degrees < 22.5 OR azimuth_degrees >= 337.5 THEN 'N'
        WHEN azimuth_degrees < 67.5 THEN 'NE'
        WHEN azimuth_degrees < 112.5 THEN 'E'
        WHEN azimuth_degrees < 157.5 THEN 'SE'
        WHEN azimuth_degrees < 202.5 THEN 'S'
        WHEN azimuth_degrees < 247.5 THEN 'SW'
        WHEN azimuth_degrees < 292.5 THEN 'W'
        ELSE 'NW'
    END
`;

/**
 * What you were doing while moving, in the few buckets worth colouring by.
 *
 * The raw field is whatever the exporter wrote — Google's `in passenger
 * vehicle`, `in subway`, `motorcycling`, next to Garmin's `running`,
 * `road_biking`, `hiking` — dozens of strings across two vocabularies, most of
 * them one-offs. Bucketed, they come down to the handful of ways a person
 * actually crosses ground, which is the number of colours a reader can hold.
 *
 * `Other` is last and stays neutral: it is the catch-all *and* the unlabelled
 * majority of a Google export, where only the semantic `activity` entries carry
 * a type at all.
 */
export const ACTIVITY_KINDS = [
    'On foot',
    'Running',
    'Cycling',
    'Driving',
    'Transit',
    'Flying',
    'Other',
] as const;

/** Index of the catch-all bucket, which is also the "not recorded" answer. */
export const ACTIVITY_OTHER = ACTIVITY_KINDS.length - 1;

/**
 * The bucketing, over a lowercased `a`. Order matters: `in passenger vehicle`
 * has to be claimed by Driving before the generic `in %` sweeps it into Transit.
 */
export const ACTIVITY_KIND_SQL = `
    CASE
        WHEN a = '' THEN ${ACTIVITY_OTHER}
        WHEN a IN ('walking', 'walk', 'on foot', 'hiking', 'hike') THEN 0
        WHEN a LIKE '%running%' OR a = 'run' THEN 1
        WHEN a LIKE '%cycl%' OR a LIKE '%bik%' THEN 2
        WHEN a IN ('in passenger vehicle', 'driving', 'motorcycling', 'in vehicle') THEN 3
        WHEN a = 'flying' THEN 5
        WHEN a LIKE 'in %' OR a LIKE 'on %' THEN 4
        ELSE ${ACTIVITY_OTHER}
    END
`;

/**
 * A point of the positions Explorer's constellation, with the normalized
 * dimension fields its filters and pies read.
 */
export interface PositionBasePoint extends ExplorerPoint {
    segId: number; // stable segment key, for patchGeoAttributes
    // Who recorded the point. A phone logs one a minute, a watch one a second
    // while an activity runs, so this is what keeps the two legible together.
    fSource: string;
    fSegmentType: string; // stationary | moving
    fActivityType: string; // walking, in passenger vehicle, … (or Unknown)
    fSemanticType: string; // Home, Work, Unknown, …
    /** NaN where the export has no coordinates for the segment. */
    lat: number;
    lon: number;
    mins: number; // segment duration in minutes
    distanceMeters: number; // 0 for stationary / missing
    placeId: string; // '' when absent
    country: string; // geo attribution; 'Unknown' when absent
    region: string;
    department: string;
    nearestCity: string;
    arrondissement: string; // Paris/Lyon/Marseille only; 'Unknown' otherwise
    presenceMins: number; // gap until the next point in time (capped at 24h)
    fNovelty: string; // 'New' the first time its ~110m cell is ever seen, else 'Seen'
    fSpeed: string; // derived-speed bucket (moving only), else 'Unknown'
    fAzimuth: string; // 8-point compass heading (moving only), else 'Unknown'
}

/** The columns zone attribution fills, some time after the import. */
type Zone = 'country' | 'region' | 'department' | 'nearestCity' | 'arrondissement';

const ZONE_COLUMNS_SQL = ['country', 'region', 'department', 'nearest_city', 'arrondissement']
    .map((column) => `${facetSql(column)} AS ${column}`)
    .join(', ');

/** Every segment, in time order. */
export async function getPositionBasePoints(): Promise<PositionBasePoint[]> {
    const points = await query<PositionBasePoint>(`
        SELECT
            seg_id,
            ${EXPLORER_POINT_SQL},
            source AS f_source,
            segment_type AS f_segment_type,
            ${facetSql('activity_type')} AS f_activity_type,
            ${facetSql('semantic_type')} AS f_semantic_type,
            COALESCE(duration_seconds, 0) / 60.0 AS mins,
            COALESCE(distance_meters, 0) AS distance_meters,
            COALESCE(place_id, '') AS place_id,
            ${ZONE_COLUMNS_SQL},
            CASE WHEN timestamp = MIN(timestamp) OVER (PARTITION BY ROUND(lat, 3), ROUND(lon, 3))
                 THEN 'New' ELSE 'Seen' END AS f_novelty,
            ${SPEED_BUCKET_SQL} AS f_speed,
            ${AZIMUTH_BUCKET_SQL} AS f_azimuth,
            0 AS presence_mins,
            COALESCE(lat, 'NaN'::DOUBLE) AS lat,
            COALESCE(lon, 'NaN'::DOUBLE) AS lon
        FROM positions
        ORDER BY timestamp, seg_id
    `);
    annotatePresenceMinutes(points);
    return points;
}

/**
 * Write the geo columns onto points already loaded by
 * {@link getPositionBasePoints}, once the background attribution has
 * filled them in. Patches in place, keyed by `seg_id`: the array reference is
 * left untouched, so the map keeps its viewport and the constellation its
 * quadtree instead of refitting on a fresh point set.
 */
export async function patchGeoAttributes(points: PositionBasePoint[]): Promise<void> {
    if (points.length === 0) return;

    const zones = await query<Pick<PositionBasePoint, 'segId' | Zone>>(
        `SELECT seg_id, ${ZONE_COLUMNS_SQL} FROM positions`
    );
    const byId = new Map(points.map((point) => [point.segId, point]));
    for (const { segId, ...zone } of zones) Object.assign(byId.get(segId) ?? {}, zone);
}

/** Reconstructed local instant (ms) of a point: midnight epoch + fractional hour. */
function instantMs(p: PositionBasePoint): number {
    return p.x + p.y * 3_600_000;
}

/**
 * Fill each point's `presenceMins` = the time until the NEXT point in the merged,
 * time-sorted series, capped at 24h (the last point gets 0). Treating the base
 * points as one piecewise-constant-position series makes Σ presence telescope to
 * the tracked span, so overlapping source layers can never double-count. Writes
 * onto the points, which come in time order.
 *
 * A point from an {@link isContinuousSource | episodic} source never reaches
 * across the gap that follows it: it is additionally capped at its own recorded
 * duration. The gap after a watch's last fix of the day is the watch being off,
 * not eight hours spent at the end of the run, and crediting it as presence is
 * how a Garmin-only import came to report weeks of standing still — the run's
 * final point swallowing every hour until the next one.
 */
export function annotatePresenceMinutes(points: PositionBasePoint[]): void {
    const GAP_CAP_MIN = 24 * 60;
    points.forEach((point, i) => {
        const next = points[i + 1];
        const gap = next ? (instantMs(next) - instantMs(point)) / 60_000 : 0;
        point.presenceMins = Math.min(
            gap,
            isContinuousSource(point.fSource) ? GAP_CAP_MIN : point.mins
        );
    });
}

/** One (month, place) bucket: hours spent in that place during that month. */
export interface MonthlyDurationData {
    month: string; // 'YYYY-MM-DD' (month bucket start)
    name: string; // country or region label
    hours: number; // duration during the month, in hours
}

/**
 * Monthly duration (in hours) spent per geographic bucket, for a bar chart race.
 * `dimension` selects the column: country or region. Rows are grouped into the
 * segment's start month; the caller accumulates them into a cumulative race.
 */
async function getMonthlyDurationByDimension(
    dimension: 'country' | 'region'
): Promise<MonthlyDurationData[]> {
    const sql = `
        SELECT
            CAST(CAST(DATE_TRUNC('month', timestamp) AS DATE) AS VARCHAR) as month,
            COALESCE(NULLIF(TRIM(${dimension}), ''), 'Unknown') as name,
            SUM(duration_seconds) / 3600.0 as hours
        FROM positions
        WHERE ${dimension} IS NOT NULL
          AND TRIM(${dimension}) <> ''
        GROUP BY month, name
        ORDER BY month ASC, hours DESC, name ASC
    `;

    const result = await query<{ month: string | null; name: string | null; hours: number | null }>(
        sql
    );
    return result.map((row) => ({
        month: row.month || '',
        name: row.name || 'Unknown',
        hours: row.hours ?? 0,
    }));
}

/** Monthly cumulative duration per country, for the bar chart race. */
export function getMonthlyDurationByCountry(): Promise<MonthlyDurationData[]> {
    return getMonthlyDurationByDimension('country');
}

/** Monthly cumulative duration per region (the level just below country). */
export function getMonthlyDurationByRegion(): Promise<MonthlyDurationData[]> {
    return getMonthlyDurationByDimension('region');
}

/** Fine-grained derived-speed histogram over the moving segments. */
export interface SpeedDistribution {
    // bins[i] = count of moving segments whose speed falls in [i, i+1) km/h, for
    // i in 0..SPEED_MAX_KMH-1; the final index (SPEED_MAX_KMH) is the '300+'
    // overflow (up to the glitch threshold).
    bins: number[];
    maxKmh: number; // overflow threshold (SPEED_MAX_KMH); bins.length === maxKmh + 1
    medianKmh: number;
    totalLegs: number; // total segments counted (all bins)
}

// Google Timeline has no native speed field, so we derive it from the segment's
// travelled distance over its duration (see sources/googleTimeline/parse). Values above this
// are GPS glitches — the tail reaches into the thousands of km/h — so we drop
// them as noise.
const SPEED_GLITCH_KMH = 400;

// Top of the 1-km/h histogram; everything from here up (to the glitch cap) folds
// into the '300+' overflow bin.
const SPEED_MAX_KMH = 300;

/**
 * Fine (1-km/h) distribution of derived travel speed across the moving segments:
 * the resolved positions of every recorder, or one source's own rows.
 *
 * Speed is `speed_kmh` (path-leg distance / duration, or the routed distance /
 * duration for a lone activity — see sources/googleTimeline/parse); stationary segments carry
 * none and are excluded. Speeds ≥ {@link SPEED_MAX_KMH} fold into a single
 * overflow bin; clearly non-physical ones (> {@link SPEED_GLITCH_KMH}) are
 * dropped as GPS noise. Null when nothing moved.
 */
export async function getSpeedDistribution(
    dateRange?: DateRange,
    source?: LocationSource
): Promise<SpeedDistribution | null> {
    const moving = `
        moving AS (
            SELECT speed_kmh AS kmh
            FROM ${tableWithin(source ? 'location_segments' : 'positions', dateRange)}
            WHERE speed_kmh BETWEEN 0 AND ${SPEED_GLITCH_KMH} ${source ? 'AND source = ?' : ''}
        )
    `;
    const params = source ? [source] : [];
    const [rows, [stats]] = await Promise.all([
        query<{ bin: number; count: number }>(
            `WITH ${moving}
             SELECT CAST(LEAST(FLOOR(kmh), ${SPEED_MAX_KMH}) AS INTEGER) AS bin, COUNT(*) AS count
             FROM moving
             GROUP BY bin`,
            params
        ),
        query<{ medianKmh: number | null; totalLegs: number }>(
            `WITH ${moving} SELECT median(kmh) AS median_kmh, COUNT(*) AS total_legs FROM moving`,
            params
        ),
    ]);
    if (stats.medianKmh === null) return null;
    const bins = new Array<number>(SPEED_MAX_KMH + 1).fill(0);
    for (const { bin, count } of rows) bins[bin] = count;
    return { bins, maxKmh: SPEED_MAX_KMH, medianKmh: stats.medianKmh, totalLegs: stats.totalLegs };
}

/** The per-day dataset `buildDays` derives after an import. */
export async function getDays(): Promise<DayRow[]> {
    return query<DayRow>(
        'SELECT * REPLACE (CAST(day AS VARCHAR) AS day) FROM position_days ORDER BY day'
    );
}

/**
 * All timestamped segments as struct-of-arrays typed columns, for the "day race"
 * map (one animated dot per logical day). Mirrors the columnar load `buildDays`
 * uses; the caller buckets these into per-day tracks in JS.
 */
export interface DayRaceSegmentRows {
    numRows: number;
    startMs: Float64Array | number[];
    endMs: Float64Array | number[];
    lat: Float64Array | number[];
    lon: Float64Array | number[];
    isStationary: Uint8Array | number[];
    /**
     * 1 → recorded by a phone logging all day, so the silence around the point
     * can be read as "still there"; 0 → by a watch, during an activity. See
     * `sources/recorders`.
     */
    isContinuous: Uint8Array | number[];
    /** One number per recorder, so two watches on the same run stay apart. */
    recorder: Uint8Array | number[];
    /** {@link ACTIVITY_KINDS} index of the leg starting at this point. */
    activity: Uint8Array | number[];
}

/**
 * Every point the day race animates.
 *
 * Provider overlap is already resolved by the `positions` view, minute by
 * minute, so a day reads as one continuous track that switches to the watch
 * wherever it was recording and back to the phone around it. `isContinuous`
 * rides along so the race can colour by who recorded each stretch.
 */
export async function getDayRaceSegments(): Promise<DayRaceSegmentRows> {
    // The activity string is folded down in the CTE so the bucketing CASE reads
    // it once under a short name instead of repeating the lower(trim(…)).
    const sql = `
        WITH s AS (
            SELECT *, lower(trim(COALESCE(CAST(activity_type AS VARCHAR), ''))) AS a
            FROM positions
            WHERE lat IS NOT NULL AND lon IS NOT NULL
        )
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS startMs,
            CAST(epoch(end_timestamp) * 1000 AS BIGINT) AS endMs,
            lat, lon,
            CAST(segment_type = 'stationary' AS INTEGER) AS isStationary,
            CAST(${IS_CONTINUOUS_SOURCE_SQL} AS INTEGER) AS isContinuous,
            CAST(${positionRankSql()} AS INTEGER) AS recorder,
            CAST(${ACTIVITY_KIND_SQL} AS INTEGER) AS activity
        FROM s
        ORDER BY startMs ASC
    `;

    const { numRows, columns } = await queryColumnar(sql);
    return {
        numRows,
        startMs: columns.startMs as Float64Array | number[],
        endMs: columns.endMs as Float64Array | number[],
        lat: columns.lat as Float64Array | number[],
        lon: columns.lon as Float64Array | number[],
        isStationary: columns.isStationary as Uint8Array | number[],
        isContinuous: columns.isContinuous as Uint8Array | number[],
        recorder: columns.recorder as Uint8Array | number[],
        activity: columns.activity as Uint8Array | number[],
    };
}
