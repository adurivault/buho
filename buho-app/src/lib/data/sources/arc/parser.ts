import { gunzipChunks } from '#lib/data/formats/gunzip.ts';
import type { LocationSegment } from '#lib/types/positions.ts';
import type { ImportEntry, SourceParser } from '../types';
import { forEachTimelineItem } from './items';
import { itemSegments, type OffsetCursor } from './segments';

/**
 * Arc's exports are named after the stretch they cover: `2025-03.json.gz` for a
 * month, `2025-03-14.json.gz` for a day.
 */
const DATED_GZ = /^\d{4}-\d{2}(-\d{2})?\.json\.gz$/i;

/** A plain file is fed to the reader in pieces, so the page can paint between them. */
const PIECE_BYTES = 4 * 1024 * 1024;

function* pieces(bytes: Uint8Array): Generator<Uint8Array> {
    for (let at = 0; at < bytes.length; at += PIECE_BYTES) {
        yield bytes.subarray(at, at + PIECE_BYTES);
    }
}

/**
 * Arc Timeline, the iPhone app that records where you go: visits to places and
 * the trips between them, sampled every few seconds.
 *
 * It exports as JSON, one gzipped file per day or per month. Finder inflates a
 * `.gz` on a double-click, so the same files also arrive as plain `.json`.
 *
 * The positions join everyone else's in the one table. Arc logs a life rather
 * than workouts, like Google Timeline, and wherever both recorded the same
 * minute the overlap is settled at the storage layer, not here.
 */
export const arcParser: SourceParser<'positions'> = {
    id: 'arc',
    label: 'Arc Timeline',
    dataset: 'positions',

    match(entry: ImportEntry, peek: string): number {
        // A gzipped file can't be peeked without inflating it whole, so it is
        // claimed on its name: nothing else Buho reads ships dated `.json.gz`.
        if (DATED_GZ.test(entry.name)) return 2;
        // Inflated, it opens on its one key.
        return /\.json$/i.test(entry.name) && peek.includes('"timelineItems"') ? 3 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<LocationSegment[]> {
        const segments: LocationSegment[] = [];
        // Shared across files: a day file with no samples at all still takes
        // the offset of the day before.
        const cursor: OffsetCursor = { offsetMinutes: 0 };

        // Oldest first, which the dated names give for free, so the carried
        // offset comes from the day before rather than from years away.
        const ordered = [...entries].sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of ordered) {
            try {
                const bytes = await entry.bytes();
                const chunks = /\.gz$/i.test(entry.name) ? gunzipChunks(bytes) : pieces(bytes);
                await forEachTimelineItem(chunks, (item) => {
                    // One at a time rather than spread: a long trip still runs
                    // to hundreds of points once thinned.
                    for (const segment of itemSegments(item, cursor)) segments.push(segment);
                });
            } catch (error) {
                // One unreadable month shouldn't cost the user the other years.
                console.warn(`Could not read "${entry.path}":`, error);
            }
        }

        return segments;
    },
};
