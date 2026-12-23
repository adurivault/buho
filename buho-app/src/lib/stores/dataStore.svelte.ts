import { forgetLibraries, forgetSampleLibrary } from '#lib/data/sources/applePhotos/previews.ts';
import { entriesFromFileList } from '#lib/data/import/entries.ts';
import { writeSession } from '#lib/data/import/session.ts';
import { downloadBlob, exportFilename } from '#lib/export/share.ts';
import {
    runImport,
    importEventProps,
    type ImportContext,
    type ImportOrigin,
    type ImportReport,
} from '#lib/data/import/runImport.ts';
import type { ImportEntry } from '#lib/data/sources/types.ts';
import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';
import {
    getInventory,
    removeSource as removeSourceRows,
    type LoadedSource,
    type SourceCount,
} from '#lib/data/queries/inventory.ts';
import { setOwner } from '#lib/data/queries/owner.ts';
import { setCountedProfiles } from '#lib/data/queries/profiles.ts';
import type { Network } from '#lib/types/messages.ts';
import type { WatchingSource } from '#lib/types/watching.ts';
import { getListeningDateBounds } from '#lib/data/queries/common.ts';
import * as db from '#lib/data/db/index.ts';
import { explorerFilters } from '#lib/stores/explorerFilters.svelte.ts';
import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
import { listeningFilterStore } from '#lib/stores/listeningFilterStore.svelte.ts';
import { listeningMeasure } from '#lib/stores/listeningMeasure.svelte.ts';
import {
    trackEvent,
    fileBucket,
    durationBucket,
    failureReason,
    errorDetails,
} from '#lib/analytics.ts';
import type { ImportStage } from '#lib/data/import/errors.ts';

const noModules = (): Record<ModuleId, boolean> =>
    Object.fromEntries(DATA_MODULES.map((module) => [module.id, false])) as Record<
        ModuleId,
        boolean
    >;

export interface LoadingState {
    status: string;
    message: string;
    /** Completion fraction in [0, 1] for a determinate progress bar. */
    progress?: number;
}

export interface ErrorState {
    message: string;
    link?: string;
}

class DataStore {
    /** Which modules are showing the sample rather than the visitor's own rows. */
    demoModules = $state<Record<ModuleId, boolean>>(noModules());
    /**
     * Which modules hold data, counted from their own table. Several can be
     * loaded at once — the tables live side by side in DuckDB.
     *
     * Keyed by module, never by export: one Garmin archive can fill
     * `step_packets` and leave `health_readings` empty, and a page asking "can I
     * draw?" must get the answer for its own table. Which *exports* are loaded
     * is the inventory's question — see {@link inventory}.
     */
    loaded = $state<Record<ModuleId, boolean>>(noModules());
    loading = $state<LoadingState | null>(null);
    error = $state<ErrorState | null>(null);

    /** Outcome of the most recent import, whatever it turned out to hold. */
    lastImport = $state<ImportReport | null>(null);

    /** Every export with rows in the tables, a sample's among them. */
    sources = $state.raw<LoadedSource[]>([]);

    /**
     * The exports imported, with what each holds. This is what makes an import
     * undoable (see `queries/inventory.ts`), so a sample's rows are left out:
     * they are not something you imported, and go on their own at the next
     * import that fills the same module.
     */
    readonly inventory = $derived(
        this.sources.filter((source) =>
            source.holdings.some((holding) => !this.demoModules[holding.module])
        )
    );

    /** How many of a module's rows each source brought, a sample's included. */
    rowsBySource(module: ModuleId): SourceCount[] {
        return this.sources.flatMap(({ id, label, holdings }) =>
            holdings
                .filter((holding) => holding.module === module)
                .map(({ rows }) => ({ source: id, label, rows }))
        );
    }

    /**
     * Whether anything on screen is invented.
     *
     * For the import dialog's warning. Anything deciding what to say about one
     * module asks {@link isSample} instead.
     */
    get isDemo(): boolean {
        return Object.values(this.demoModules).some(Boolean);
    }

    /** Whether this module in particular is showing a sample. */
    isSample(module: ModuleId): boolean {
        return this.demoModules[module];
    }

    /** Whether an import or a removal is under way. */
    get isLoading(): boolean {
        return !!this.loading;
    }

    /**
     * Whether reloading the page would lose anything: a module holding the
     * visitor's own rows, or an import still under way. The sample does not
     * count — it comes back with one click.
     */
    get holdsOwnData(): boolean {
        return this.isLoading || this.ownModules.length > 0;
    }

    /** The modules holding the visitor's own rows rather than the sample. */
    readonly ownModules = $derived(
        DATA_MODULES.map((module) => module.id).filter(
            (id) => this.loaded[id] && !this.demoModules[id]
        )
    );

    /** Whether something changed since the visitor last had it all in a file. */
    private changed = $state(false);

    /** Whether closing the tab would lose what is in no file of the visitor's. */
    readonly unsaved = $derived(this.changed && this.ownModules.length > 0);

    /** Keep everything loaded in one file, to be dropped back later (see `import/session.ts`). */
    async saveSession() {
        this.setLoading({ status: 'saving', message: 'Saving your session...', progress: 0 });
        try {
            const file = await writeSession(this.ownModules, (progress) => {
                this.setLoading({ status: 'saving', message: 'Saving your session...', progress });
            });
            downloadBlob(file, exportFilename('session', 'buho'));
            this.changed = false;
            this.error = null;
            this.loading = null;
            trackEvent('session-save', { modules: this.ownModules.length });
        } catch (e) {
            console.error(e);
            this.setError('Failed to save your session');
        }
    }

    /** The sample was written into this module's table: say so, and open its views. */
    async loadDemoData(module: ModuleId) {
        // The sample is a dataset to look at, not an export to import — so it is
        // reported by module, like every other "which page is this about?".
        trackEvent('demo-load', { module });
        this.demoModules[module] = true;
        await this.rowsChanged([module]);
        this.error = null;
        this.loading = null;
    }

    /**
     * The sample in this module is gone — replaced by an import or cleared.
     *
     * Filters picked while exploring it go with it: an invented artist or a
     * made-up café left selected would filter the user's own rows down to
     * nothing, with no sign of why.
     */
    private forgetSample(module: ModuleId) {
        this.demoModules[module] = false;
        explorerFilters[module].reset();
        if (module === 'photos') forgetSampleLibrary();
    }

    /** These modules are about to be written to or emptied: stop what reads them. */
    async rowsChanging(modules: ModuleId[]) {
        if (modules.includes('positions')) await geoEnrichment.clear();
    }

    /**
     * The rows of these modules changed, whichever way: count again what is
     * loaded, and rebuild what is derived from them. The one path for an
     * import, a removal and a sample coming or going.
     */
    async rowsChanged(modules: ModuleId[]) {
        await this.refreshLoaded();
        await this.refreshInventory();
        // Bounds come from the whole table, not this drop: a Deezer import
        // reaching back to 2011 has to widen a range Spotify's export set.
        if (modules.includes('listening')) {
            listeningFilterStore.setBounds(await getListeningDateBounds());
        }
        if (modules.includes('positions') && this.loaded.positions) void geoEnrichment.start();
    }

    setLoading(loading: LoadingState | null) {
        this.loading = loading;
    }

    setError(error: ErrorState | string | null) {
        if (typeof error === 'string') {
            this.error = { message: error };
        } else {
            this.error = error;
        }
        this.loading = null;
    }

    reset() {
        this.demoModules = noModules();
        this.loaded = noModules();
        this.loading = null;
        this.error = null;
        this.lastImport = null;
        this.changed = false;
        this.sources = [];
        geoEnrichment.reset();
        listeningMeasure.reset();
        forgetLibraries();
    }

    /**
     * Handles a drop, whatever it turns out to hold — see `runImport` for the
     * pipeline itself. This is the part that belongs to the app: the progress
     * bar, the sample flags, what is loaded afterwards, the analytics.
     *
     * Only what the first screen needs is awaited: read → parse → insert. What
     * is derived from positions follows in the background (see `geoEnrichment`).
     */
    async handleImport(
        source: ImportEntry[] | (() => Promise<ImportEntry[]>),
        origin: ImportOrigin = {}
    ) {
        const startedAt = Date.now();
        // Everything the analytics needs whichever way this ends. `stage` is
        // moved along as the import advances, so a failure says *where* it
        // broke: reading an archive, parsing it, or storing what came out.
        let stage: ImportStage = 'read';
        let fileCount = 0;
        const context: ImportContext = {
            pick: origin.pick ?? 'drop',
            surface: origin.surface ?? 'unknown',
            expected: origin.expected ?? 'none',
            // Whether this drop lands on an empty app or adds to what is there:
            // the second import is the one that says people came back.
            adding: Object.values(this.loaded).some(Boolean),
        };
        this.setLoading({ status: 'reading', message: 'Reading files...', progress: 0.05 });
        // Unzipping and parsing are plain JavaScript; only storing needs the
        // engine. Starting it here lets it download while they run.
        db.warmUpDuckDB();

        try {
            // Gathering happens inside the try: opening a zip is where an import
            // most often fails (an oversized archive can't be unpacked in a tab),
            // and that message has to reach the user rather than become an
            // unhandled rejection.
            const entries = typeof source === 'function' ? await source() : source;
            fileCount = entries.length;

            const outcome = await runImport(entries, {
                progress: (state) => this.setLoading(state),
                stage: (next) => (stage = next),
                // A parser that threw took its whole service down with it while
                // the rest of the drop carried on. Reported one event per
                // service, since which one broke is the entire content of the
                // signal.
                parserFailed: (parser, error) =>
                    trackEvent('parse-error', {
                        parser,
                        files: fileBucket(entries.length),
                        ...errorDetails(error),
                    }),
                isSample: (module) => this.demoModules[module],
                sampleReplaced: (module) => this.forgetSample(module),
                moduleIncoming: (module) => this.rowsChanging([module]),
            });
            const { report } = outcome;

            this.error = null;
            await this.rowsChanged(report.modules.map((m) => m.module));
            if (!outcome.alreadySaved) this.changed = true;
            this.lastImport = report;

            this.setLoading({ status: 'done', message: 'Done', progress: 1 });
            await new Promise((r) => setTimeout(r, 300));
            this.loading = null;

            trackEvent('import-done', importEventProps(outcome, context, Date.now() - startedAt));
        } catch (e) {
            console.error(e);
            trackEvent('import-error', {
                reason: failureReason(e),
                // The code says what kind of failure; these say where in our
                // code it happened, which is what an `unknown` needs most.
                ...errorDetails(e),
                // Reading, parsing and storing fail for different reasons and
                // are fixed in different places; the code alone doesn't say
                // which, since out-of-memory happens at all three.
                stage,
                files: fileBucket(fileCount),
                ms: durationBucket(Date.now() - startedAt),
                pick: context.pick,
                surface: context.surface,
                expected: context.expected,
                adding: context.adding,
            });
            this.setError({
                message: e instanceof Error ? e.message : 'Failed to process files',
            });
        }
    }

    /**
     * File-picker entry point, for the two hidden inputs.
     *
     * The reader is passed unevaluated so an oversized-zip failure lands inside
     * `handleImport`'s catch rather than escaping as an unhandled rejection.
     */
    async handleFiles(files: FileList | File[], origin: ImportOrigin = {}) {
        return this.handleImport(() => entriesFromFileList(files), origin);
    }

    /**
     * Throw a sample away and leave the module empty.
     *
     * The whole table goes rather than a subset of its rows. That is safe
     * precisely because sample and real rows never coexist — an import drops the
     * table on the way in whenever it holds the sample — and it is why this
     * cannot reuse `removeSource`, which deletes by the catalog id that invented
     * rows do not carry.
     */
    async clearDemo(id: ModuleId) {
        if (!this.demoModules[id]) return;
        await this.takeOut('Clearing the sample...', 'Failed to clear the sample', async () => {
            await this.rowsChanging([id]);
            for (const { spec } of db.tablesOf(id)) await db.dropTable(spec.table);
            this.forgetSample(id);
            return [id];
        });
    }

    /**
     * Remove everything one export contributed.
     *
     * The counterpart to imports always accumulating: without it, a drop made by
     * mistake could only be undone by reloading the page and re-importing
     * everything else. Deletion is scoped to that source's own rows, so the
     * services sharing its table stay where they are.
     */
    async removeSource(id: string) {
        await this.takeOut('Removing...', 'Failed to remove that source', async () => {
            const touched = await removeSourceRows(id);
            await this.rowsChanging(touched);
            // The pictures go with the rows they belong to.
            if (touched.includes('photos')) forgetLibraries();
            return touched;
        });
    }

    /** Say which names are the reader's own on a messaging service (see `queries/owner.ts`). */
    async setOwner(network: Network, names: string[]) {
        await this.alter(
            'Sorting out who wrote what...',
            'Failed to change who you are',
            async () => {
                await setOwner(network, names);
                return ['messages'];
            }
        );
    }

    /** Say which profiles of a streaming account count (see `queries/profiles.ts`). */
    async setProfiles(source: WatchingSource, names: string[]) {
        await this.alter(
            'Counting those profiles...',
            'Failed to change which profiles count',
            async () => {
                await setCountedProfiles(source, names);
                return ['watching'];
            }
        );
    }

    /** Run a removal behind the progress bar; `remove` returns the modules that lost rows. */
    private takeOut(message: string, failure: string, remove: () => Promise<ModuleId[]>) {
        return this.alter(message, failure, async () => {
            const touched = await remove();
            // It described an import that no longer fully stands.
            this.lastImport = null;
            return touched;
        });
    }

    /** Change rows behind the progress bar; `change` returns the modules it touched. */
    private async alter(message: string, failure: string, change: () => Promise<ModuleId[]>) {
        this.setLoading({ status: 'changing', message, progress: 0.3 });
        try {
            await db.initDuckDB();
            await this.rowsChanged(await change());
            this.changed = true;
            this.error = null;
            this.loading = null;
        } catch (e) {
            console.error(e);
            this.setError({ message: e instanceof Error ? e.message : failure });
        }
    }

    /**
     * Which modules hold data, counted from the tables themselves.
     *
     * The single writer of `loaded`. Counting rather than setting a flag is what
     * makes removal work: a flag left standing is a sidebar entry lighting up
     * for an empty module.
     */
    async refreshLoaded() {
        try {
            const next = noModules();
            for (const module of DATA_MODULES) {
                for (const table of db.countedTables(module.id)) {
                    if ((await db.countRows(table)) > 0) next[module.id] = true;
                }
                if (next[module.id]) await db.completeTables(module.id);
            }
            // Which measures the listening views can offer is a property of the
            // same rows and changes with them: a scrobbles export brings plays
            // carrying no duration, and removing the Spotify one can leave only
            // those. Settled *before* `loaded` opens the views, so none of them
            // gets to render a page of zeroes first.
            await listeningMeasure.refresh();
            this.loaded = next;
        } catch (error) {
            console.error('Failed to work out what is loaded:', error);
        }
    }

    /** What is loaded, export by export. */
    async refreshInventory() {
        try {
            this.sources = await getInventory();
        } catch (error) {
            console.error('Failed to list what is loaded:', error);
            this.sources = [];
        }
    }
}

export const dataStore = new DataStore();
