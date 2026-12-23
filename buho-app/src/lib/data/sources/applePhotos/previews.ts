import { readAllChildren, readFile, type FileSystemEntryLike } from '#lib/data/import/fsEntries.ts';

/**
 * The previews Photos renders of every picture, read from a dropped library.
 *
 * Photos keeps, beside the originals, small JPEGs of each picture as it
 * shows it — edits and rotation applied — under `resources/derivatives/`,
 * one folder per first character of the asset's uuid: a few hundred pixels
 * wide in the folder itself, smaller still in `masters/` (the names osxphotos
 * reads them by). Nothing is read up front: the dropped folder is held for
 * the session, a folder is listed the first time a picture in it is wanted,
 * and the file itself is only handed to an `<img>` as an object URL, which
 * reads nothing until the browser draws it. Like everything else, it stays in
 * the tab and is gone with it.
 *
 * Only a library dropped whole has them; `Photos.sqlite` dropped on its own
 * does not, and the pages fall back to drawing without pictures.
 */

/** What an `<img>` can show: HEIC only decodes in Safari, so it comes last. */
const IMAGE = /\.(jpe?g|png|webp|heic)$/i;
const DECODES_EVERYWHERE = /\.(jpe?g|png|webp)$/i;
/** A uuid in Photos' own spelling, which every preview's name starts with. */
const UUID_LENGTH = 36;

/** One folder of previews, by the uuid each file belongs to. */
type Listing = Map<string, FileSystemEntryLike[]>;

interface Library {
    root: FileSystemEntryLike;
    /** The invented one that comes with the sample. */
    sample: boolean;
    folders: Map<string, Promise<FileSystemEntryLike | null>>;
    listings: Map<string, Promise<Listing>>;
}

export type PreviewSize = 'small' | 'large';

const libraries: Library[] = [];
const urls = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

/** Hold on to a dropped library, to read previews from for the rest of the session. */
export function rememberLibrary(root: FileSystemEntryLike, sample = false): void {
    if (libraries.some((library) => library.root.fullPath === root.fullPath)) return;
    libraries.push({ root, sample, folders: new Map(), listings: new Map() });
    notify();
}

/** Let go of every library, with the previews already handed out. */
export const forgetLibraries = (): void => keepLibraries(() => false);

/** Let go of the sample's, and keep the one a real import may have just brought. */
export const forgetSampleLibrary = (): void => keepLibraries(({ sample }) => !sample);

function keepLibraries(keep: (library: Library) => boolean): void {
    const kept = libraries.filter(keep);
    libraries.splice(0, Infinity, ...kept);
    for (const url of urls.values()) {
        void url.then((value) => value && URL.revokeObjectURL(value));
    }
    urls.clear();
    notify();
}

export const libraryCount = (): number => libraries.length;

/** Be told when a library is remembered or forgotten. Returns the unsubscribe. */
export function onLibrariesChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** A folder of the library, by its path from the root; null if it is not there. */
function folder(library: Library, path: string[]): Promise<FileSystemEntryLike | null> {
    const key = path.join('/');
    let found = library.folders.get(key);
    if (!found) {
        found = (async () => {
            const parent =
                path.length === 1 ? library.root : await folder(library, path.slice(0, -1));
            if (!parent) return null;
            const children = await readAllChildren(parent);
            return children.find((c) => c.isDirectory && c.name === path[path.length - 1]) ?? null;
        })();
        library.folders.set(key, found);
    }
    return found;
}

function listing(library: Library, path: string[]): Promise<Listing> {
    const key = path.join('/');
    let found = library.listings.get(key);
    if (!found) {
        found = (async () => {
            const byUuid: Listing = new Map();
            const dir = await folder(library, path);
            for (const file of dir ? await readAllChildren(dir) : []) {
                if (!file.isFile || !IMAGE.test(file.name)) continue;
                const uuid = file.name.slice(0, UUID_LENGTH).toUpperCase();
                const list = byUuid.get(uuid);
                if (list) list.push(file);
                else byUuid.set(uuid, [file]);
            }
            return byUuid;
        })();
        library.listings.set(key, found);
    }
    return found;
}

/** The files with their sizes, the ones every browser decodes first. */
async function sized(entries: FileSystemEntryLike[]): Promise<File[]> {
    const files = (await Promise.all(entries.map(readFile))).filter((f): f is File => f != null);
    return files.sort(
        (a, b) =>
            Number(!DECODES_EVERYWHERE.test(a.name)) - Number(!DECODES_EVERYWHERE.test(b.name))
    );
}

/** Smallest or largest of the files the browser can decode, the others after. */
function pick(files: File[], size: PreviewSize): File | null {
    const decodable = files.filter((f) => DECODES_EVERYWHERE.test(f.name));
    const pool = decodable.length ? decodable : files;
    if (!pool.length) return null;
    return pool.reduce((best, file) =>
        size === 'small'
            ? file.size < best.size
                ? file
                : best
            : file.size > best.size
              ? file
              : best
    );
}

/** The preview file of a picture, in the first library that has one. */
export async function previewFile(uuid: string, size: PreviewSize): Promise<File | null> {
    const id = uuid.toUpperCase();
    const shard = id.charAt(0);
    for (const library of libraries) {
        const derivatives = await sized(
            (await listing(library, ['resources', 'derivatives', shard])).get(id) ?? []
        );
        const masters = await sized(
            (await listing(library, ['resources', 'derivatives', 'masters', shard])).get(id) ?? []
        );
        // The masters thumbnail is the small one; a large view wants the
        // biggest rendering there is.
        const found =
            size === 'small'
                ? (pick(masters, 'small') ?? pick(derivatives, 'small'))
                : (pick(derivatives, 'large') ?? pick(masters, 'large'));
        if (found) return found;
    }
    return null;
}

/**
 * An object URL for a picture's preview, or null when no library dropped this
 * session has one. Each is made once and kept until the libraries are let go.
 */
export function previewUrl(uuid: string, size: PreviewSize = 'small'): Promise<string | null> {
    const key = `${size}:${uuid}`;
    let url = urls.get(key);
    if (!url) {
        url = previewFile(uuid, size).then((file) => (file ? URL.createObjectURL(file) : null));
        urls.set(key, url);
    }
    return url;
}
