import type { HierarchyNode } from 'd3';
import type { FilterState } from '#lib/types/filters.ts';
import { filterValue } from '#lib/utils/filters.ts';

/**
 * How a hierarchy chart reads the cross-filter: which nodes are selected, which
 * fall outside the selection, and where the view should be focused. The filter
 * is the source of truth; a chart only ever writes the path of what was clicked.
 */

export interface SelectableDatum {
    /** The node's identity and its filter value. */
    name: string;
    /** The dimension it filters; the root and the folds have none. */
    filterKey?: string;
    isOther?: boolean;
}

/**
 * A stable identity for a node: its path of names from the root, each with its
 * dimension where it carries one — siblings on two dimensions can share a name.
 */
export function pathKey<T extends SelectableDatum>(node: HierarchyNode<T>): string {
    return node
        .ancestors()
        .map(({ data }) => (data.filterKey ? `${data.filterKey}\u0002${data.name}` : data.name))
        .reverse()
        .join('\u0001');
}

export function hasSelection(state: FilterState, keys: readonly string[]): boolean {
    return keys.some((k) => k in state);
}

/**
 * Whether a node is inside the selection: for every active filter, the node's
 * ancestor on that dimension holds one of its values. A node with nothing on
 * the dimension — the filter is on a deeper level, or on one this branch skips —
 * stays lit if it leads to the selection. A value found nowhere in the tree,
 * folded into an "Other" or compacted away, says nothing about such a node.
 */
export function nodeMatches<T extends SelectableDatum>(
    node: HierarchyNode<T>,
    state: FilterState,
    keys: readonly string[]
): boolean {
    const ancestors = node.ancestors();
    const root = ancestors[ancestors.length - 1];
    for (const key of keys) {
        const value = filterValue(state, key);
        if (value === null) continue;
        const holds = ({ data }: HierarchyNode<T>) => data.filterKey === key && data.name === value;
        const ancestor = ancestors.find(({ data }) => data.filterKey === key);
        if (ancestor) {
            if (!holds(ancestor)) return false;
        } else if (!node.find(holds) && root.find(holds)) {
            return false;
        }
    }
    return true;
}

/** Whether the selection names this very node: its own dimension holds it. */
export function isSelected<T extends SelectableDatum>(
    node: HierarchyNode<T>,
    state: FilterState,
    keys: readonly string[]
): boolean {
    const { filterKey, name } = node.data;
    return !!filterKey && filterValue(state, filterKey) === name && nodeMatches(node, state, keys);
}

/**
 * Where the view should be focused: the deepest node on the filtered path that
 * still has children — a view is never focused on a leaf.
 */
export function selectionFocus<T extends SelectableDatum>(
    root: HierarchyNode<T>,
    state: FilterState
): HierarchyNode<T> {
    let node = root;
    for (;;) {
        const child = node.children?.find(
            ({ data }) =>
                !data.isOther &&
                data.filterKey !== undefined &&
                filterValue(state, data.filterKey) === data.name
        );
        if (!child?.children?.length) return node;
        node = child;
    }
}

/** The filters that select `node`: one per level of its path below the root. */
export const pathFilters = <T extends SelectableDatum>(
    node: HierarchyNode<T>
): [key: string, value: string][] =>
    node
        .ancestors()
        .reverse()
        .flatMap(({ data }): [string, string][] =>
            data.filterKey ? [[data.filterKey, data.name]] : []
        );
