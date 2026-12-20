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
    isOther?: boolean;
}

/** The cross-filter dimension a node belongs to, or undefined for none. */
export type KeyOf<T> = (node: HierarchyNode<T>) => string | undefined;

/** A stable identity for a node: its path of names from the root. */
export function pathKey<T extends SelectableDatum>(node: HierarchyNode<T>): string {
    return node
        .ancestors()
        .map((a) => a.data.name)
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
 * ancestor on that dimension holds one of its values. A filter on a level
 * deeper than the node leaves it lit — it is an ancestor of the selection.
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
        const ancestor = ancestors.find((a) => keyOf(a) === key);
        if (ancestor && !values.has((ancestor.data as SelectableDatum).name)) return false;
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
