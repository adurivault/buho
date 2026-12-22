import { POSITION_DAYS_TABLE, queryColumnar, replaceRows } from '../db';
import { computeDays, type DaySegment } from './daysDataset';

/**
 * Build (or rebuild) the `position_days` table from `location_segments`.
 * Runs once before `attributeZones` — everything but the place labels comes from
 * the segments alone — then again after it, so the start place carries its city
 * and country (see `stores/geoEnrichment`). Loads the
 * segments once (as epoch-ms), computes
 * the day rows in JS (see `daysDataset.ts`), and materialises them.
 */
export async function buildDays(): Promise<void> {
    // Columnar load (see queryColumnar): avoids the per-row toJSON + camelCase
    // churn of query() over ~140k segments — the whole set crosses as typed
    // column arrays and becomes DaySegment[] in a single allocation pass.
    const { numRows, columns } = await queryColumnar(`
        SELECT
            CAST(epoch(timestamp) * 1000 AS BIGINT) AS startMs,
            CAST(epoch(end_timestamp) * 1000 AS BIGINT) AS endMs,
            lat, lon,
            segment_type AS segmentType,
            COALESCE(place_id, '') AS placeId,
            COALESCE(semantic_type, '') AS semanticType,
            CAST(COALESCE(duration_seconds, 0) AS DOUBLE) AS durationSeconds,
            CAST(COALESCE(distance_meters, 0) AS DOUBLE) AS distanceMeters,
            COALESCE(nearest_city, 'Unknown') AS nearestCity,
            COALESCE(country, 'Unknown') AS country
        FROM positions
        WHERE lat IS NOT NULL AND lon IS NOT NULL
        ORDER BY startMs ASC
    `);

    const startMs = columns.startMs,
        endMs = columns.endMs,
        lat = columns.lat,
        lon = columns.lon;
    const segmentType = columns.segmentType,
        placeId = columns.placeId,
        semanticType = columns.semanticType;
    const durationSeconds = columns.durationSeconds,
        distanceMeters = columns.distanceMeters;
    const nearestCity = columns.nearestCity,
        country = columns.country;

    const norm: DaySegment[] = new Array(numRows);
    for (let i = 0; i < numRows; i++) {
        norm[i] = {
            startMs: Number(startMs[i]),
            endMs: Number(endMs[i]),
            lat: Number(lat[i]),
            lon: Number(lon[i]),
            segmentType: String(segmentType[i]),
            placeId: placeId[i] ? String(placeId[i]) : '',
            semanticType: semanticType[i] ? String(semanticType[i]) : '',
            durationSeconds: Number(durationSeconds[i]) || 0,
            distanceMeters: Number(distanceMeters[i]) || 0,
            nearestCity: nearestCity[i] ? String(nearestCity[i]) : 'Unknown',
            country: country[i] ? String(country[i]) : 'Unknown',
        };
    }

    await replaceRows(POSITION_DAYS_TABLE, computeDays(norm));
}
