/** A stretch of a number line; null leaves that side open. */
export interface NumericRange {
    min: number | null;
    max: number | null;
}

/** What one filter holds: a value of its dimension, or a range for a dimension read as numbers. */
export type FilterValue = string | NumericRange;

/** The filters in force, by dimension key. */
export type FilterState = Record<string, FilterValue>;

/**
 * Which view a filter change came from. Analytics-only: the same dimension can
 * be filtered from a pie, the treemap, a satellite bar or a brush, and knowing
 * which control people actually reach for is the point of tracking it.
 */
export type FilterOrigin =
    | 'pie'
    | 'treemap'
    | 'bar'
    | 'constellation'
    | 'map'
    | 'date-range'
    | 'search'
    | 'emoji'
    | 'unknown';

/**
 * The part of an Explorer's filter store a chart needs to read and set filters.
 */
export interface ExplorerFilterStore {
    readonly activeFilters: FilterState;
    setFilter(key: string, value: FilterValue, origin?: FilterOrigin): void;
    removeFilter(key: string, origin?: FilterOrigin): void;
}
