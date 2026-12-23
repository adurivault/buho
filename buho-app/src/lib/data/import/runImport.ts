import * as db from '#lib/data/db/index.ts';
import type { ModuleId } from '#lib/data/modules.ts';
import { getOwners } from '#lib/data/queries/owner.ts';
import { readDrop, type DropResult } from '#lib/data/sources/registry.ts';
import type { ImportEntry } from '#lib/data/sources/types.ts';
import type { MessageRow } from '#lib/types/messages.ts';
import { bucket, durationBucket, fileBucket } from '#lib/analytics.ts';
import { buildMessageRows } from './buildRows';
import { ImportError, type ImportStage } from './errors';
import { SESSION_FILE, contentsOf, readManifest, restoreSession } from './session';

/** What one drop put into one module. */
export interface ModuleImportCount {
    module: ModuleId;
    /** Rows stored, in whatever the module counts in — plays, points, messages. */
    rows: number;
    /** The catalog ids of the exports recognised, e.g. `['deezer', 'spotify']`. */
    services: string[];
}

/**
 * What the last import actually recognised.
 *
 * The user never declares a format, and since one drop can fill several modules
 * at once — a Garmin export always fills two — the app has to say what it found
 * and where it went. Including the files it made nothing of.
 */
export interface ImportReport {
    modules: ModuleImportCount[];
    unrecognisedFiles: number;
}

/**
 * How an import talks back to whoever runs it. The pipeline itself holds no
 * state: the store owns the progress bar, the sample flags and the geo
 * enrichment, and is told when each of them has to move.
 */
export interface ImportHooks {
    progress(state: { status: string; message: string; progress: number }): void;
    /** Where the import is, so a failure can say where it broke. */
    stage(stage: ImportStage): void;
    /** A parser threw; the rest of the drop carries on without its service. */
    parserFailed(parser: string, error: unknown): void;
    /** Whether this module currently holds the sample. */
    isSample(module: ModuleId): boolean;
    /** The sample in this module was dropped to make room for real rows. */
    sampleReplaced(module: ModuleId): void;
    /** This module is about to be written: whatever reads its rows has to stop. */
    moduleIncoming(module: ModuleId): Promise<void>;
}

export interface ImportOutcome {
    report: ImportReport;
    /** Rows per catalog id of the export they came from. */
    rowsByService: Map<string, number>;
    failedParsers: string[];
    files: number;
    /** Whether all of it came from a saved session, so the reader has it in a file already. */
    alreadySaved: boolean;
}

/** One module's share of a drop: what to store, and how to count it. */
interface ModuleLoad {
    module: ModuleId;
    /** What the progress line calls the rows. */
    noun: string;
    rows: number;
    /** Rows per export they came from, by catalog id. */
    services: Map<string, number>;
    store(): Promise<void>;
}

/** Rows bound for one table. */
interface TableLoad {
    /** Rows per export they came from; none for a table kept beside the module's own. */
    services: Map<string, number>;
    store(): Promise<void>;
}

function tableLoad<Row>(table: db.TableSpec<Row>, rows: Row[]): TableLoad {
    const services = new Map<string, number>();
    if (!db.isBeside(table)) {
        const serviceOf = db.exportOf(table);
        for (const row of rows) add(services, serviceOf(row), 1);
    }
    return { services, store: () => db.insertRows(table, rows) };
}

const add = (totals: Map<string, number>, service: string, rows: number) =>
    totals.set(service, (totals.get(service) ?? 0) + rows);

function moduleLoad(module: ModuleId, noun: string, ...tables: TableLoad[]): ModuleLoad {
    const services = new Map<string, number>();
    for (const table of tables) {
        for (const [service, rows] of table.services) add(services, service, rows);
    }
    return {
        module,
        noun,
        rows: [...services.values()].reduce((total, rows) => total + rows, 0),
        services,
        store: async () => {
            for (const { store } of tables) await store();
        },
    };
}

/** What a drop puts in each module. */
function moduleLoads(drop: DropResult, messages: MessageRow[]): ModuleLoad[] {
    return [
        moduleLoad('listening', 'plays', tableLoad(db.PLAYS_TABLE, drop.plays)),
        moduleLoad('watching', 'viewings', tableLoad(db.VIEWINGS_TABLE, drop.viewings)),
        moduleLoad('messages', 'messages', tableLoad(db.MESSAGES_TABLE, messages)),
        moduleLoad('activity', 'entries', tableLoad(db.GOOGLE_ACTIVITY_TABLE, drop.activity)),
        moduleLoad('positions', 'positions', tableLoad(db.LOCATION_SEGMENTS_TABLE, drop.positions)),
        moduleLoad(
            'steps',
            'step packets',
            tableLoad(db.STEP_PACKETS_TABLE, drop.steps),
            tableLoad(db.GAIT_READINGS_TABLE, drop.gait)
        ),
        moduleLoad(
            'health',
            'health readings',
            tableLoad(db.HEALTH_READINGS_TABLE, drop.health),
            tableLoad(db.SLEEP_STRETCHES_TABLE, drop.sleep)
        ),
        moduleLoad(
            'photos',
            'photos',
            tableLoad(db.PHOTOS_TABLE, drop.photos),
            tableLoad(db.PHOTO_FACES_TABLE, drop.photoFaces)
        ),
    ].filter((load) => load.rows > 0);
}

/** The export a drop was mostly about — the one line that names an import. */
function dominant(totals: Map<string, number>): string {
    let best = 'none';
    let most = -1;
    for (const [service, rows] of totals) {
        if (rows > most) {
            best = service;
            most = rows;
        }
    }
    return best;
}

/**
 * Make room for real rows in a module that is showing the sample.
 *
 * Called by every module, just before its first real rows are written: the
 * sample sits in the module's own table, and since imports accumulate, leaving
 * it there would blend invented days into the user's own with no way to tell
 * them apart again. Only the module being filled is cleared — a drop of music
 * must not claim the sample conversations are now yours.
 *
 * The whole of its tables goes, which is safe because the sample never shares one with
 * real rows: this is the only way real rows reach a module holding it.
 */
async function replaceSample(module: ModuleId, hooks: ImportHooks): Promise<void> {
    if (!hooks.isSample(module)) return;
    for (const { spec } of db.tablesOf(module)) await db.dropTable(spec.table);
    hooks.sampleReplaced(module);
}

/**
 * Read → parse → store one drop, whatever it turns out to hold.
 *
 * There is one importer because there is one router: `readDrop` sniffs every
 * file and hands it to the parser that claims it, so a drop is never declared —
 * neither its format nor which dataset it belongs to. One folder can carry a
 * Spotify export next to a WhatsApp chat and a Garmin archive, and all three
 * land where they belong.
 *
 * Imports **accumulate**, always: re-importing the same file is a no-op thanks
 * to the dedupe in `insertRows`. Sample data is the one exception and is
 * dropped on the way in, module by module — see {@link replaceSample}.
 *
 * @throws {ImportError} When the drop holds nothing Buho can store.
 */
export async function runImport(
    entries: ImportEntry[],
    hooks: ImportHooks
): Promise<ImportOutcome> {
    if (entries.length === 0) {
        // Almost always the same cause: a large export split across several
        // zips, some of which hold nothing but photos and videos.
        throw new ImportError(
            'empty-selection',
            'No readable file in what you selected. Big exports are split across several zips and some hold only photos — try the other ones.'
        );
    }

    hooks.stage('parse');
    hooks.progress({
        status: 'parsing',
        message: 'Working out what you dropped...',
        progress: 0.2,
    });
    // A saved session holds rows, not an export: no parser has anything to read in it.
    const saved = entries.filter(({ name }) => SESSION_FILE.test(name));
    const sessions = await Promise.all(
        saved.map(async (entry) => ({ entry, manifest: await readManifest(entry) }))
    );
    const drop = await readDrop(entries.filter((entry) => !saved.includes(entry)));
    const { failures, unrecognisedFiles, threads } = drop;
    for (const { parser, error } of failures) hooks.parserFailed(parser, error);

    if (threads.length) {
        hooks.progress({
            status: 'parsing',
            message: `Reading ${threads.length.toLocaleString()} conversations...`,
            progress: 0.25,
        });
    }
    // A sample's owner is invented, and goes when the first real rows arrive.
    const owners =
        threads.length && db.isReady() && !hooks.isSample('messages')
            ? await getOwners()
            : undefined;
    const loads = moduleLoads(drop, buildMessageRows(threads, owners));

    const restored = sessions.flatMap(({ manifest }) => contentsOf(manifest));

    if (loads.length === 0 && restored.length === 0) {
        if (threads.length || drop.gait.length) {
            // Recognised, but empty: a conversation with no messages, walking
            // measures with no step to go with. Silently reporting success would
            // look like the drop was ignored.
            throw new ImportError(
                'recognised-empty',
                'Those files were recognised but hold nothing to import — an empty conversation, or an export with no history in it.'
            );
        }
        throw new ImportError(
            // A parser blew up on everything it claimed, so the drop was
            // recognised — reporting it as unreadable would send us looking at
            // the export instead of at the bug.
            failures.length ? 'recognised-empty' : 'unrecognised',
            `Nothing Buho reads in ${entries.length.toLocaleString()} file${entries.length > 1 ? 's' : ''}. Here's what it can read: Spotify's *extended* streaming history, a Deezer .xlsx, a Last.fm scrobbles .json, the Apple Music play activity, a Netflix account export, Prime Video's Viewing History.csv, Apple TV's Video Play Activity.csv, a Google Timeline, Arc or Dawarich export (GeoJSON, not GPX), Takeout's My Activity as JSON, Messenger or Instagram archives, WhatsApp .txt chats, a Telegram result.json, the chat.db of Messages on a Mac, a Garmin, Fitbit, Oura or Apple Health export, or an Apple Photos library.`
        );
    }

    hooks.stage('store');
    // Only seen when parsing beat the engine's download: a small file, on a
    // first visit, dropped without warning.
    if (!db.isReady()) {
        hooks.progress({
            status: 'loading',
            message: 'Starting the data engine...',
            progress: 0.3,
        });
    }
    await db.initDuckDB();
    const byModule = new Map<ModuleId, { rows: number; services: Set<string> }>();
    const rowsByService = new Map<string, number>();
    const tally = (module: ModuleId, rows: number, services: Iterable<[string, number]>) => {
        const found = byModule.get(module) ?? { rows: 0, services: new Set() };
        found.rows += rows;
        for (const [service, count] of services) {
            found.services.add(service);
            add(rowsByService, service, count);
        }
        byModule.set(module, found);
    };
    const makeRoom = async (module: ModuleId) => {
        await hooks.moduleIncoming(module);
        await replaceSample(module, hooks);
    };

    for (const { entry, manifest } of sessions) {
        const contents = contentsOf(manifest);
        for (const { module } of contents) await makeRoom(module);
        await restoreSession(entry, manifest, (share) =>
            hooks.progress({
                status: 'importing',
                message: 'Opening your saved session...',
                progress: 0.4 + 0.5 * share,
            })
        );
        for (const { module, rows, services } of contents) {
            tally(module, rows, Object.entries(services));
        }
    }

    for (const [index, { module, noun, rows, services, store }] of loads.entries()) {
        hooks.progress({
            status: 'importing',
            message: `Importing ${rows.toLocaleString()} ${noun}...`,
            progress: 0.4 + (0.55 * index) / loads.length,
        });
        await makeRoom(module);
        await store();
        tally(module, rows, services);
    }

    return {
        report: {
            modules: [...byModule].map(([module, { rows, services }]) => ({
                module,
                rows,
                services: [...services].sort(),
            })),
            unrecognisedFiles,
        },
        alreadySaved: loads.length === 0,
        rowsByService,
        failedParsers: failures.map(({ parser }) => parser),
        files: entries.length,
    };
}

/**
 * How the files were handed over, for the import analytics.
 *
 * `pick` and `surface` are two questions, not one: dropping onto the window and
 * dropping into the dialog are the same gesture in different places, and which
 * of the two is failing is only answerable if they are told apart.
 */
export type ImportPick = 'drop' | 'file' | 'folder';
export type ImportSurface =
    | 'window'
    | 'dialog'
    | 'onboarding'
    | 'source-page'
    | 'viewer'
    | 'module'
    | 'calendar'
    | 'unknown';

export interface ImportOrigin {
    pick?: ImportPick;
    surface?: ImportSurface;
    /**
     * The export the user said they were about to drop, where they were asked —
     * only the onboarding funnel asks. Everywhere else the format is sniffed and
     * nothing is declared, so this is the one place "what they meant to import"
     * can be compared with what actually arrived.
     */
    expected?: string;
}

export interface ImportContext extends Required<ImportOrigin> {
    /** Whether the drop landed on an app that already held data. */
    adding: boolean;
}

/** The properties of the `import-done` analytics event for a successful import. */
export function importEventProps(
    outcome: ImportOutcome,
    context: ImportContext,
    elapsedMs: number
): Record<string, string | boolean> {
    const { report, rowsByService, failedParsers, files } = outcome;
    return {
        // The export the drop was mostly about, on its own property: Umami breaks
        // one property down at a time, so this is what makes "which service do
        // people import?" a single readable chart. Which modules it filled
        // follows from it and is not sent — `services` says everything the drop
        // carried.
        service: dominant(rowsByService),
        services: [...rowsByService.keys()].sort().join('+'),
        rows: bucket(report.modules.reduce((total, m) => total + m.rows, 0)),
        files: fileBucket(files),
        // Files Buho opened and made nothing of. A service shipping a format we
        // stopped recognising shows up here first.
        unread: fileBucket(report.unrecognisedFiles),
        // A success that still lost a service. Empty on a clean import.
        failed: [...failedParsers].sort().join('+'),
        ms: durationBucket(elapsedMs),
        pick: context.pick,
        surface: context.surface,
        expected: context.expected,
        // Whether the drop held what the funnel led them to fetch. Only
        // meaningful when one was declared — "unknown" everywhere else.
        asExpected:
            context.expected === 'none' ? 'unknown' : String(rowsByService.has(context.expected)),
        // "First import" vs "came back with another export".
        adding: context.adding,
    };
}
