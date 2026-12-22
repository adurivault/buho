import { subdomainOf } from '#lib/utils/site.ts';

export interface TreemapNode {
    /**
     * Identity AND cross-filter value: a click filters `filterKey` on it, so this
     * must be the value the data actually carries, never a prettified one. Use
     * `label` for display.
     */
    name: string;
    /** What to show instead of `name`, when the stored value isn't presentable. */
    label?: string;
    /** The dimension it filters. Levels can be skipped, so its depth doesn't tell. */
    filterKey?: string;
    /** What opens it elsewhere: a link, or a service's own address for a track. */
    href?: string | null;
    /** A leaf that stands for no single value — a fold, or the "—" rest — so nothing to filter on. */
    isOther?: boolean;
    value?: number;
    children?: TreemapNode[];
}

/** One level of a treemap. */
export interface TreemapLevel {
    /** The dimension its tiles filter. */
    key: string;
    /** What the tile folding its smallest values is called: "Other cities". */
    other: string;
}

/** A level read off records: the field that holds its value. */
export interface FieldLevel<P> extends TreemapLevel {
    field: keyof P & string;
    /** Display text of a value. */
    label?: (value: string) => string;
}

/** The values of a subtree added up: only the leaves carry one. */
export function nodeTotal(node: TreemapNode): number {
    if (!node.children) return node.value ?? 0;
    return node.children.reduce((sum, child) => sum + nodeTotal(child), 0);
}

/**
 * Folds, at each level, the children whose share of their parent is under
 * `minShare` into one leaf, named after the level they sit on. The treemap
 * derives the share from pixels: the smallest tile worth drawing over the plot's
 * area. It is relative to the parent because a parent fills the whole plot once
 * opened.
 */
export function bucketByShare(
    node: TreemapNode,
    minShare: number,
    levels: readonly TreemapLevel[]
): TreemapNode {
    if (!node.children) return { ...node };

    const threshold = nodeTotal(node) * minShare;
    const kept: TreemapNode[] = [];
    let folded = 0;
    let foldedKey: string | undefined;
    for (const child of node.children) {
        const total = nodeTotal(child);
        if (total >= threshold) {
            kept.push(bucketByShare(child, minShare, levels));
            continue;
        }
        folded += total;
        foldedKey ??= child.filterKey;
    }
    if (folded > 0) {
        const name = levels.find(({ key }) => key === foldedKey)?.other ?? 'Other';
        kept.push({ name, isOther: true, value: folded });
    }
    return { ...node, children: kept };
}

/**
 * Build a hierarchy from rows that carry an ordered list of `levels`, each a
 * `{ name, key }` pair, plus a `value`. The caller passes only the levels it
 * wants (skipping absent ones), so a foreign point can be
 * country → region → city even though it has no department in between — the
 * level's `key` (not its depth) drives cross-filtering. A node that is BOTH a
 * destination (rows end there) and a parent (deeper rows exist) gets a
 * placeholder "—" leaf for its direct value, so d3.sum (leaves only) doesn't
 * drop it. Since levels can be skipped, one name can sit at one depth under two
 * keys — a channel and a video titled like it — and those stay two nodes: a
 * merged one would filter on whichever key came first.
 */
export interface PathLevel {
    name: string;
    /** Display text; `name` stays the filter value. */
    label?: string;
    key?: string; // the cross-filter dimension this level belongs to
}
export interface PathRow {
    levels: PathLevel[];
    value: number;
    /** What opens the destination node elsewhere, if anything does. */
    href?: string | null;
}

/**
 * Records added up by the values they hold on `levels`, one row per distinct
 * path. A record skips the levels it has no value on; with none on the first,
 * it has no place in the hierarchy and is left out.
 */
export function pathRows<P>(
    points: Iterable<P>,
    levels: readonly FieldLevel<P>[],
    weight: (point: P) => number,
    hrefOf?: (point: P) => string | null
): PathRow[] {
    const rows = new Map<string, PathRow>();
    for (const point of points) {
        const path: PathLevel[] = [];
        for (const { key, field, label } of levels) {
            const name = point[field] as string | null;
            if (name && name !== 'Unknown') path.push({ name, label: label?.(name), key });
        }
        if (path[0]?.key !== levels[0].key) continue;
        const id = levelsKey(path);
        const row = rows.get(id);
        if (row) row.value += weight(point);
        else rows.set(id, { levels: path, value: weight(point), href: hrefOf?.(point) });
    }
    return [...rows.values()];
}

/**
 * Settles a site → host pair of levels once every row is in. A site seen under
 * one host only loses the host level — a level with a single tile is a click
 * for nothing — and is labelled with that host instead, so fr.example.org
 * still reads as such. A site with several keeps one node per subdomain,
 * labelled "fr", "en"…, and its bare-domain rows go straight to what lies
 * below, beside them. A level's `name` stays the full value: it is what the
 * filter holds. Mutates `rows`.
 */
export function groupHostsBySite(rows: PathRow[], siteKey: string, hostKey: string): void {
    const hostsBySite = new Map<string, Set<string>>();
    const pairs: [row: PathRow, at: number][] = [];
    for (const row of rows) {
        const at = row.levels.findIndex((l) => l.key === siteKey);
        if (at < 0 || row.levels[at + 1]?.key !== hostKey) continue;
        const site = row.levels[at].name;
        let hosts = hostsBySite.get(site);
        if (!hosts) hostsBySite.set(site, (hosts = new Set()));
        hosts.add(row.levels[at + 1].name);
        pairs.push([row, at]);
    }

    for (const [row, at] of pairs) {
        const site = row.levels[at];
        const host = row.levels[at + 1];
        if (hostsBySite.get(site.name)!.size === 1) {
            site.label = host.name;
            row.levels.splice(at + 1, 1);
        } else if (host.name === site.name) {
            row.levels.splice(at + 1, 1);
        } else {
            host.label = subdomainOf(host.name, site.name);
        }
    }
}

/**
 * Settles a first word → query pair of levels once every row is in. A one-word
 * query opens the group of the longer ones that share its word ("google" beside
 * "google maps"); with no longer one, its word level goes — it would only
 * repeat the query. Groups are read per parent. Mutates `rows`.
 */
export function groupQueriesByWord(rows: PathRow[], wordKey: string, queryKey: string): void {
    const shared = new Set<string>();
    const single: [row: PathRow, at: number, group: string][] = [];
    for (const row of rows) {
        const at = row.levels.findIndex((l) => l.key === wordKey);
        if (at < 0 || row.levels[at + 1]?.key !== queryKey) continue;
        const group = levelsKey(row.levels.slice(0, at + 1));
        if (/\S\s+\S/.test(row.levels[at + 1].name)) shared.add(group);
        else single.push([row, at, group]);
    }
    for (const [row, at, group] of single) {
        if (!shared.has(group)) row.levels.splice(at, 1);
    }
}

/**
 * The identity of a path: each level's key and name, since a name alone can
 * belong to two keys. NUL can't appear in either, so it can't collide.
 */
function levelsKey(levels: PathLevel[]): string {
    let key = '';
    for (const level of levels) key += levelKey(level);
    return key;
}

const levelKey = (level: PathLevel) => `\u0000${level.key ?? ''}\u0000${level.name}`;

export function buildPathHierarchy(rows: PathRow[], rootName: string): TreemapNode {
    const root: TreemapNode = { name: rootName, children: [] };
    const nodeByKey = new Map<string, TreemapNode>([['', root]]);

    for (const row of rows) {
        const levels = row.levels.filter((l) => l && l.name != null && l.name !== '');
        if (levels.length === 0) continue;

        let parent = root;
        // The key grows one segment at a time rather than being re-serialised at
        // every level: a large hierarchy walks hundreds of thousands of levels,
        // and JSON.stringify over a growing array dominated the build.
        let prefix = '';
        for (const level of levels) {
            prefix += levelKey(level);
            let node = nodeByKey.get(prefix);
            if (!node) {
                node = {
                    name: level.name,
                    label: level.label,
                    filterKey: level.key,
                    children: [],
                };
                nodeByKey.set(prefix, node);
                parent.children!.push(node);
            }
            parent = node;
        }
        parent.value = (parent.value ?? 0) + row.value;
        // First one wins: rows sharing a destination are the same subject seen
        // several times, so any of their links points at it.
        if (row.href && !parent.href) parent.href = row.href;
    }

    normalizePathNode(root);
    // The root stays a container even when empty (normalize would otherwise turn
    // a childless node into a leaf).
    if (!root.children) root.children = [];
    return root;
}

/** Turn empty-children nodes into leaves; split mixed nodes via a "—" leaf. */
function normalizePathNode(node: TreemapNode): void {
    if (!node.children || node.children.length === 0) {
        node.children = undefined;
        return;
    }
    if (node.value && node.value > 0) {
        node.children.push({ name: '—', isOther: true, value: node.value });
        node.value = undefined;
    }
    for (const child of node.children) normalizePathNode(child);
}
