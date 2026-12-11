import { openSqlite } from '#lib/data/formats/sqlite.ts';
import type { PhotoLibrary } from '#lib/types/photos.ts';
import type { ImportEntry, SourceParser } from '../types';
import { readPhotosLibrary } from './library';

/**
 * Apple Photos, read from the library itself rather than from an export.
 *
 * Photos has no export of what it knows about a library — the people, the
 * places, the scores — so the library is dropped as it is, and of everything
 * in it only `database/Photos.sqlite` and its write-ahead log are opened (see
 * `entries.ts`, which does not walk the originals). The database can also be
 * dropped on its own, copied out of the library from the Finder.
 */

/** The library's database, and the log Photos writes ahead of it. */
const DATABASE = /^Photos\.sqlite$/i;
const LOG = /^Photos\.sqlite-wal$/i;

/** Where an entry sits, so a database is paired with the log beside it. */
const folderOf = (path: string) =>
    path.slice(0, path.length - (path.split('/').pop() ?? '').length);

export const applePhotosParser: SourceParser<'photos'> = {
    id: 'apple-photos',
    label: 'Apple Photos',
    dataset: 'photos',

    match(entry: ImportEntry): number {
        return DATABASE.test(entry.name) || LOG.test(entry.name) ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<PhotoLibrary> {
        const read: PhotoLibrary = { photos: [], faces: [] };
        // One drop can hold several libraries; each database reads with its own log.
        for (const database of entries.filter((entry) => DATABASE.test(entry.name))) {
            const folder = folderOf(database.path);
            const log = entries.find(
                (entry) => LOG.test(entry.name) && folderOf(entry.path) === folder
            );
            const db = await openSqlite(await database.bytes(), await log?.bytes());
            try {
                // Not spread into `push`: a large library is more rows than a
                // call takes arguments.
                const library = readPhotosLibrary(db);
                for (const row of library.photos) read.photos.push(row);
                for (const face of library.faces) read.faces.push(face);
            } finally {
                db.close();
            }
        }
        return read;
    },
};
