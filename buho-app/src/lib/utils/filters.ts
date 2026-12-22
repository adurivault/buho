import type { FilterState, NumericRange } from '#lib/types/filters.ts';

/** The value a dimension is filtered on, or null when it has no filter (or a range). */
export function filterValue(filters: FilterState, key: string): string | null {
    const filter = filters[key];
    return typeof filter === 'string' ? filter : null;
}

/** The range a dimension is filtered on, or null when it has no filter (or a value). */
export function filterRange(filters: FilterState, key: string): NumericRange | null {
    const filter = filters[key];
    return typeof filter === 'object' ? filter : null;
}
