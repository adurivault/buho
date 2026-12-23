import { csvHeader, forEachCsvRow } from '#lib/data/formats/csv.ts';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { ArtistIndex } from './artists';
import { PLAY_COLUMNS, playsOf, stretchOf } from './plays';

/**
 * Apple Music, out of the export of an Apple account ("Apple Media Services
 * information"): a zip holding a zip holding a folder of spreadsheets, with every
 * purchase and every app beside the music.
 *
 * `Apple Music Play Activity.csv` has the plays and no artists; the other files
 * here are read for the artists alone (see `artists.ts`).
 */

const PLAYS = /^Apple Music Play Activity\b.*\.csv$/i;
const LISTS = /^Apple Music - .*\.csv$/i;
const LIBRARY = /^Apple Music Library Tracks\b.*\.json$/i;

/** The two names the lists have for their "Artist - Title". */
const LIST_COLUMNS = ['Track Description', 'Track Name', 'Date Played'] as const;

interface LibraryTrack {
    Title?: unknown;
    Artist?: unknown;
    Album?: unknown;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

export const appleMusicParser: SourceParser = {
    id: 'apple-music',

    match(entry: ImportEntry, peek: string): number {
        if (PLAYS.test(entry.name)) {
            return csvHeader(peek).includes('Event Start Timestamp') ? 1 : 0;
        }
        return LISTS.test(entry.name) || LIBRARY.test(entry.name) ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const artists = new ArtistIndex();
        const stretches: NonNullable<ReturnType<typeof stretchOf>>[] = [];

        for (const entry of entries) {
            if (PLAYS.test(entry.name)) {
                await forEachCsvRow(chunksOf(entry), PLAY_COLUMNS, (row) => {
                    const stretch = stretchOf(row);
                    if (stretch) stretches.push(stretch);
                });
            } else if (LISTS.test(entry.name)) {
                await forEachCsvRow(chunksOf(entry), LIST_COLUMNS, (row) => {
                    const text = row['Track Description'] || row['Track Name'];
                    if (text) artists.describe(text, row['Date Played']);
                });
            } else {
                try {
                    const tracks: unknown = JSON.parse(await entry.text());
                    for (const track of Array.isArray(tracks) ? (tracks as LibraryTrack[]) : []) {
                        artists.add(textOf(track?.Title), textOf(track?.Artist), {
                            album: textOf(track?.Album),
                        });
                    }
                } catch {
                    // The library only helps with names: the plays stand without it.
                }
            }
        }

        return { plays: playsOf(stretches, artists) };
    },
};
