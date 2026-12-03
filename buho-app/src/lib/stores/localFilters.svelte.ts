import type {
    ExplorerFilterStore,
    FilterOrigin,
    FilterState,
    FilterValue,
} from '#lib/types/filters.ts';

/**
 * A cross-filter store that belongs to one figure.
 *
 * The Explorer's charts take their zoom and highlight from a filter store, so
 * a guide that shows one of them alone gives it this instead of the Explorer's
 * own: clicking in the guide drives that one chart and never leaves a filter
 * waiting in the Explorer. In memory only, like every store here.
 */
export class LocalFilterStore implements ExplorerFilterStore {
    #filters = $state<FilterState>({});

    get activeFilters(): FilterState {
        return this.#filters;
    }

    setFilter(key: string, value: FilterValue, _origin?: FilterOrigin): void {
        this.#filters = { ...this.#filters, [key]: value };
    }

    removeFilter(key: string, _origin?: FilterOrigin): void {
        if (!(key in this.#filters)) return;
        const next = { ...this.#filters };
        delete next[key];
        this.#filters = next;
    }
}
