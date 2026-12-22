import type { LocationSegment } from '#lib/types/positions.ts';
import type { DayRow } from '#lib/data/geo/daysDataset.ts';
import { positionRankSql } from '../sources/recorders';
import { defineTable } from './table';

/**
 * Recorded positions, a Google Timeline point and a watch fix alike: the same
 * fact at different resolutions. `source` is part of the key, since a phone's
 * point sharing a second and a rounded position with a watch's is still a
 * separate observation.
 *
 * Views read the `positions` view, never this table: minute by minute, it keeps
 * the best recorder that has a point (see `sources/recorders.ts`). A chart
 * reading the table instead would not look broken, it would quietly
 * double-count.
 */
export const LOCATION_SEGMENTS_TABLE = defineTable<LocationSegment>()({
    table: 'location_segments',
    // A watch standing still writes the same fix repeatedly. The two types keep
    // apart a Timeline trip and the first point of its path, which start at the
    // same second in the same place and say different things.
    key: ['source', 'timestamp', 'lat', 'lon', 'segment_type', 'activity_type'],
    columns: {
        source: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        end_timestamp: 'TIMESTAMP',
        duration_seconds: 'DOUBLE',
        lat: 'DOUBLE',
        lon: 'DOUBLE',
        segment_type: 'VARCHAR',
        activity_type: 'VARCHAR',
        semantic_type: 'VARCHAR',
        place_id: 'VARCHAR',
        distance_meters: 'DOUBLE',
        speed_kmh: 'DOUBLE',
        azimuth_degrees: 'DOUBLE',
        altitude_m: ['DOUBLE', (segment) => segment.altitudeMeters],
        heart_rate: 'INTEGER',
        cadence_spm: 'INTEGER',
    },
    derived: {
        superseded: 'BOOLEAN',
        // Declared here so they can always be read; `attributeZones` fills them.
        country: 'VARCHAR',
        region: 'VARCHAR',
        department: 'VARCHAR',
        nearest_city: 'VARCHAR',
        city_km: 'DOUBLE',
        arrondissement: 'VARCHAR',
        seg_id: 'INTEGER',
    },
    rowId: 'seg_id',
    // Over the whole table and never incrementally: a Garmin export arriving
    // second supersedes the Timeline already loaded, a Timeline arriving second
    // does not bring back what the watch covers, and removing the watch does.
    afterChange: (table) => [
        `UPDATE ${table} SET superseded = ${positionRankSql(`${table}.source`)} > (
             SELECT MIN(${positionRankSql('other.source')})
             FROM ${table} other
             WHERE date_trunc('minute', other.timestamp)
                 = date_trunc('minute', ${table}.timestamp)
         )`,
        // Survives the column being NULL before a recompute.
        `CREATE OR REPLACE VIEW positions AS
         SELECT * FROM ${table} WHERE superseded IS NOT TRUE`,
    ],
});

/** One row per day, worked out from the positions: see `geo/buildDays.ts`. */
export const POSITION_DAYS_TABLE = defineTable<DayRow>()({
    table: 'position_days',
    columns: {
        day: 'VARCHAR',
        start_place_id: 'VARCHAR',
        start_semantic_type: 'VARCHAR',
        start_lat: 'DOUBLE',
        start_lon: 'DOUBLE',
        start_city: 'VARCHAR',
        start_country: 'VARCHAR',
        start_place_km: 'DOUBLE',
        start_fill: 'VARCHAR',
        km_traveled: 'DOUBLE',
        max_dist_from_start_km: 'DOUBLE',
        distinct_places: 'INTEGER',
        visit_count: 'INTEGER',
        moving_minutes: 'DOUBLE',
        stationary_minutes: 'DOUBLE',
        segment_count: 'INTEGER',
        departure_hour: 'DOUBLE',
        return_hour: 'DOUBLE',
        amplitude_hours: 'DOUBLE',
        discovered_new: 'BOOLEAN',
    },
});
