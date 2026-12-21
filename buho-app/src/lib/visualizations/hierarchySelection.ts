import type { HierarchyNode } from 'd3';
import type { FilterScalar, FilterState } from '#lib/types/filters.ts';

/**
 * How a hierarchy chart reads the cross-filter: which nodes are selected, which
 * fall outside the selection, and where the view should be focused. The filter
 * is the source of truth; a chart only ever writes the path of what was clicked.
 */

export interface SelectableDatum {
    /** The node's identity and its filter value. */
    name: string;
    /** Its dimension, where levels can be skipped and depth doesn't tell. */
    filterKey?: string;
    isOther?: boolean;
}

/** The cross-filter dimension a node belongs to, or undefined for none. */
export type KeyOf<T> = (node: HierarchyNode<T>) => string | undefined;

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

/** A filter's values as strings, or null for none (or one, like a range, that names no node). */
export function filterValues(state: FilterState, key: string): Set<string> | null {
    const v = state[key];
    if (v === undefined || v === null) return null;
    if (v instanceof Set) return new Set([...v].map(String));
    if (Array.isArray(v)) return new Set(v.map(String));
    if (typeof v === 'object') return null;
    return new Set([String(v as FilterScalar)]);
}

/** The single value a filter holds, for following it down the hierarchy. */
export function filterScalar(state: FilterState, key: string): string | null {
    const values = filterValues(state, key);
    return values && values.size > 0 ? [...values][0] : null;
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
export function nodeMatches<T>(
    node: HierarchyNode<T>,
    state: FilterState,
    keys: readonly string[],
    keyOf: KeyOf<T>
): boolean {
    const ancestors = node.ancestors();
    for (const key of keys) {
        const values = filterValues(state, key);
        if (!values) continue;
        const holds = (n: HierarchyNode<T>) =>
            keyOf(n) === key && values.has((n.data as SelectableDatum).name);
        const ancestor = ancestors.find((a) => keyOf(a) === key);
        if (ancestor) {
            if (!holds(ancestor)) return false;
        } else if (!node.find(holds) && ancestors[ancestors.length - 1].find(holds)) {
            return false;
        }
    }
    return true;
}

/** Whether the selection names this very node: its own dimension holds it. */
export function isSelected<T extends SelectableDatum>(
    node: HierarchyNode<T>,
    state: FilterState,
    keys: readonly string[],
    keyOf: KeyOf<T>
): boolean {
    const key = keyOf(node);
    if (!key) return false;
    return filterScalar(state, key) === node.data.name && nodeMatches(node, state, keys, keyOf);
}

/**
 * Where the view should be focused: the deepest node on the filtered path that
 * still has children — a view is never focused on a leaf.
 */
export function selectionFocus<T extends SelectableDatum>(
    root: HierarchyNode<T>,
    state: FilterState,
    keyOf: KeyOf<T>
): HierarchyNode<T> {
    let node = root;
    for (;;) {
        const child = node.children?.find((c) => {
            if (c.data.isOther) return false;
            const key = keyOf(c);
            return key != null && c.data.name === filterScalar(state, key);
        });
        if (!child?.children?.length) return node;
        node = child;
    }
}

/** The filters that select `node`: one per level of its path below the root. */
export function pathFilters<T extends SelectableDatum>(
    node: HierarchyNode<T>,
    keyOf: KeyOf<T>
): [key: string, value: string][] {
    const out: [string, string][] = [];
    for (const n of node.ancestors().reverse().slice(1)) {
        const key = keyOf(n);
        if (key) out.push([key, n.data.name]);
    }
    return out;
}
