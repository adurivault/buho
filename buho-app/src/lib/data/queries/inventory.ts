import type { IconName } from '#lib/components/icons.ts';
import type { Network } from '#lib/types/messages.ts';
import { CATALOG_SOURCES, type CatalogSource } from '#lib/data/sources/catalog.ts';
import type { ModuleId } from '#lib/data/modules.ts';
import {
    MODULE_TABLES,
    countRows,
    removeRows,
    scopeOf,
    type ModuleTable,
} from '#lib/data/db/index.ts';
import { OWNER_IS_GUESSED, getOwners } from './owner';
import { getProfiles, type ProfileCount } from './profiles';

/**
 * What is currently loaded, source by source — and how to take one back out.
 *
 * Imports only ever accumulate, so "what is in there" stops being answerable by
 * the last drop. This is the answer, and the undo: one row per export that
 * actually contributed something, with the counts it contributed and a removal
 * scoped to its own rows.
 */

/** One source's share of one module. */
export interface SourceHolding {
    module: ModuleId;
    rows: number;
}

/** How many of a module's rows one export brought. */
export interface SourceCount {
    source: string;
    label: string;
    rows: number;
}

/** One export that is currently loaded. */
export interface LoadedSource {
    id: string;
    label: string;
    icon: IconName;
    /** Set for the messaging services, which share one glyph. */
    network?: Network;
    /** What it holds, per module it feeds. Never empty. */
    holdings: SourceHolding[];
    /** Everything it holds, across modules. */
    rows: number;
    /**
     * The names taken for the reader's own, for the messaging services that
     * export without saying whose conversations they are.
     */
    owners?: string[];
    /** The profiles of a streaming account, and which of them count. */
    profiles?: ProfileCount[];
}

/** The tables an export writes to: those of the modules it fills, save another export's own. */
const tablesOf = ({ id, fills }: CatalogSource): ModuleTable[] =>
    MODULE_TABLES.filter(
        ({ module, from }) => fills.includes(module) && (!('source' in from) || from.source === id)
    );

/**
 * Every source with rows in the database, in catalog order.
 *
 * Catalog order rather than by size: the list sits in a dialog with a remove
 * button on each line, and rows that reorder themselves under the cursor as
 * counts change are rows you misclick.
 */
export async function getInventory(): Promise<LoadedSource[]> {
    const loaded: LoadedSource[] = [];
    const owners = await getOwners();
    const profiles = await getProfiles();

    for (const source of CATALOG_SOURCES) {
        const byModule = new Map<ModuleId, number>();

        for (const table of tablesOf(source)) {
            if (table.beside) continue;
            const rows = await countRows(table.spec.table, scopeOf(table, source.id));
            if (rows > 0) byModule.set(table.module, (byModule.get(table.module) ?? 0) + rows);
        }

        if (byModule.size === 0) continue;
        const holdings = [...byModule].map(([module, rows]) => ({ module, rows }));
        loaded.push({
            id: source.id,
            label: source.label,
            icon: source.icon,
            network: source.network,
            holdings,
            rows: holdings.reduce((total, holding) => total + holding.rows, 0),
            ...(source.network && OWNER_IS_GUESSED.has(source.network)
                ? { owners: owners.get(source.network) ?? [] }
                : {}),
            ...(profiles.some((profile) => profile.source === source.id)
                ? { profiles: profiles.filter((profile) => profile.source === source.id) }
                : {}),
        });
    }

    return loaded;
}

/**
 * Remove everything one export contributed, leaving every other source intact.
 *
 * Its own rows where a table is shared, the whole table where it isn't — the next
 * import creates it again. Returns the modules that lost rows, so the caller
 * knows which summaries and filters to rebuild.
 */
export async function removeSource(id: string): Promise<ModuleId[]> {
    const source = CATALOG_SOURCES.find((candidate) => candidate.id === id);
    if (!source) throw new Error(`Unknown source "${id}"`);
    for (const table of tablesOf(source)) await removeRows(table, id);
    return source.fills;
}
