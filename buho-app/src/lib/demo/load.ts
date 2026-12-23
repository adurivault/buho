import {
    GOOGLE_ACTIVITY_TABLE,
    HEALTH_READINGS_TABLE,
    LOCATION_SEGMENTS_TABLE,
    MESSAGES_TABLE,
    PHOTOS_TABLE,
    PHOTO_FACES_TABLE,
    PLAYS_TABLE,
    SLEEP_STRETCHES_TABLE,
    STEP_PACKETS_TABLE,
    VIEWINGS_TABLE,
    initDuckDB,
    insertRows,
} from '#lib/data/db/index.ts';
import { buildMessageRows } from '#lib/data/import/buildRows.ts';
import { createScanner, rowsFromScan } from '#lib/data/sources/appleHealth/records.ts';
import { rememberLibrary } from '#lib/data/sources/applePhotos/previews.ts';
import { parseSpotifyData } from '#lib/data/sources/spotify/parse.ts';
import { parseTimelineData } from '#lib/data/sources/googleTimeline/parse.ts';
import { parseActivityEntry } from '#lib/data/sources/googleActivity/parser.ts';
import { viewingOf } from '#lib/data/sources/netflix/parser.ts';
import { stepPacketsFromFiles } from '#lib/data/sources/garmin/stepPackets.ts';
import { healthReadingsFromFiles } from '#lib/data/sources/garmin/healthReadings.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';

/**
 * Builds invented data and loads it, on request.
 *
 * Only ever on a click: a sample that loads itself is a page of somebody else's
 * habits presented as the visitor's own.
 *
 * Each generator is imported dynamically so that the models, the catalogs and
 * the vocabularies stay out of the main bundle. Nobody who came here with their
 * own export should be downloading a fake one.
 *
 * Every sample takes the same road as a real import — through the parser, the
 * Garmin builders, or `buildMessageRows` — rather than writing rows straight to
 * DuckDB. If the sample skipped a step the import performs, it would be a
 * sample of something the app never actually shows. The photos are the exception:
 * their export is a database, and writing one to read it back would take SQLite's
 * other half.
 *
 * The watch, location, activity and watching samples are one person (`life.ts`), so
 * loading them together lines their days up on the calendar.
 */

/**
 * How to build each module's sample. The `hasDemo` flags of `data/modules.ts` say
 * which modules have one, for the buttons: reading it here would load this file.
 */
export const BUILDERS: Partial<Record<ModuleId, () => Promise<void>>> = {
    listening: async () => {
        const { generateListening } = await import('./listening');
        await insertRows(PLAYS_TABLE, parseSpotifyData(generateListening()));
    },
    watching: async () => {
        const { generateViewings } = await import('./watching');
        const viewings = generateViewings().map((row) => viewingOf(row));
        await insertRows(
            VIEWINGS_TABLE,
            viewings.filter((viewing) => viewing !== null)
        );
    },
    messages: async () => {
        const { generateConversations } = await import('./messages');
        await insertRows(MESSAGES_TABLE, buildMessageRows(generateConversations()));
    },
    positions: async () => {
        const { generateTimeline } = await import('./places');
        await insertRows(LOCATION_SEGMENTS_TABLE, parseTimelineData(generateTimeline()));
    },
    activity: async () => {
        const { generateMyActivity } = await import('./activity');
        const rows = generateMyActivity().map(parseActivityEntry);
        await insertRows(
            GOOGLE_ACTIVITY_TABLE,
            rows.filter((row) => row !== null)
        );
    },
    steps: async () => {
        const { generateWatchFiles } = await import('./watch');
        await insertRows(STEP_PACKETS_TABLE, stepPacketsFromFiles(generateWatchFiles()));
    },
    health: async () => {
        const [{ generateWatchFiles }, { generateNights }] = await Promise.all([
            import('./watch'),
            import('./nights'),
        ]);
        await insertRows(HEALTH_READINGS_TABLE, healthReadingsFromFiles(generateWatchFiles()));
        const { sleep } = rowsFromScan(
            { ...createScanner().result(), sleep: generateNights() },
            Intl.DateTimeFormat().resolvedOptions().timeZone
        );
        await insertRows(SLEEP_STRETCHES_TABLE, sleep);
    },
    photos: async () => {
        const [{ generatePhotos }, { sampleLibrary }] = await Promise.all([
            import('./photos'),
            import('./pictures'),
        ]);
        const { photos, faces, scenes } = generatePhotos();
        await insertRows(PHOTOS_TABLE, photos);
        await insertRows(PHOTO_FACES_TABLE, faces);
        rememberLibrary(sampleLibrary(scenes), true);
    },
};

/**
 * Build and load the sample for one module.
 *
 * A no-op for a module with no sample, and while any import is already running:
 * a second one landing mid-flight would report progress over the first.
 */
export async function loadDemo(module: ModuleId): Promise<void> {
    const build = BUILDERS[module];
    if (!build || dataStore.loading) return;

    dataStore.setLoading({ status: 'loading', message: 'Building the sample…' });

    try {
        await initDuckDB();
        await dataStore.rowsChanging([module]);
        await build();
        await dataStore.loadDemoData(module);
    } catch (error) {
        dataStore.setError(
            error instanceof Error ? error.message : 'Could not build the sample data'
        );
    } finally {
        dataStore.setLoading(null);
    }
}

/** Every module's sample, for the pages that read across them. */
export async function loadEveryDemo(): Promise<void> {
    for (const { id } of DATA_MODULES) await loadDemo(id);
}
