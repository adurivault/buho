import type { TimePoint } from '#lib/visualizations/constellation.ts';

/** A record on an Explorer's constellation, with the two facets every Explorer has. */
export interface ExplorerPoint extends TimePoint {
    /** DAYOFWEEK as a string, '0' (Sunday) to '6'. */
    dow: string;
    year: string;
}

/**
 * The columns of a {@link TimePoint}, for any table with a `timestamp`: its day
 * across, its hour up. Every point starts matched; the filters are applied to
 * the points in JavaScript, never by reading them again.
 */
export const TIME_POINT_SQL = `
    epoch_ms(DATE(timestamp)::TIMESTAMP) AS x,
    CAST(hour(timestamp) + minute(timestamp) / 60.0 + second(timestamp) / 3600.0 AS DOUBLE) AS y,
    CAST(timestamp AS VARCHAR) AS at,
    TRUE AS matched`;

/** The columns of an {@link ExplorerPoint}. */
export const EXPLORER_POINT_SQL = `${TIME_POINT_SQL},
    CAST(DAYOFWEEK(timestamp) AS VARCHAR) AS dow,
    CAST(YEAR(timestamp) AS VARCHAR) AS year`;

/** The columns of a `SearchablePoint`, before any search ran. */
export const UNSEARCHED_SQL = `'' AS search_term, 0 AS search_mask`;

/** A text facet's value; 'Unknown' where the export left it out or blank. */
export const facetSql = (column: string) =>
    `COALESCE(NULLIF(TRIM(CAST(${column} AS VARCHAR)), ''), 'Unknown')`;

/** A yes/no facet; 'Unknown' where the service never recorded which it was. */
export const flagSql = (column: string) =>
    `CASE ${column} WHEN TRUE THEN 'True' WHEN FALSE THEN 'False' ELSE 'Unknown' END`;
