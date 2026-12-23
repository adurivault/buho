import { collect, type Chunks } from '../formats/inflate';
import { openZip, type ZipMember } from '../formats/zip';
import type { ImportEntry } from '../sources/types';
import { READ_CSV } from '../sources/csvFiles';
import { ImportError } from './errors';
import { readAllChildren, readFile, type FileSystemEntryLike } from './fsEntries';
import { rememberLibrary } from '../sources/applePhotos/previews';

/**
 * Everything the user can hand over — a zip, a picked folder, loose files, a
 * drag-and-drop — reduced to one flat list of lazily-readable entries.
 *
 * A folder comes in three ways: dropped (`DataTransferItem.webkitGetAsEntry`),
 * picked with the File System Access API where there is one (`folderPicker.ts`),
 * or picked with a `webkitdirectory` input everywhere else.
 */

/** Text files worth opening. Everything else in an export is an attachment. */
const READABLE = /\.(json|jsonl|txt|gpx|tcx)$/i;
/**
 * Binary formats a parser can read: Garmin ships its raw data as `.fit`, Deezer
 * its whole export as one `.xlsx`, Strava gzips every track file it hands back
 * — `.fit.gz`, and the odd `.tcx.gz` from a decade ago — and Arc gzips each day
 * or month of its timeline as `.json.gz`.
 *
 * An .xlsx is a zip, but it is deliberately *not* expanded as one below — its
 * members are XML fragments meaningless on their own, and the Deezer parser
 * opens the workbook itself. A `.gz` is not expanded here either: it wraps a
 * single file, which the parser claiming it inflates itself.
 *
 * Apple Health's `export.xml` is text, but read a piece at a time: it runs to
 * hundreds of megabytes, close to the longest string an engine will build. Its
 * name is in the phone's language, so any `.xml` gets its head looked at.
 *
 * Apple Photos' `Photos.sqlite` is a database file, opened whole by SQLite,
 * along with the write-ahead log Photos keeps beside it. Apple's Messages keeps
 * its own the same way: `chat.db` on a Mac, and in an iPhone backup a file named
 * after the hash of its path.
 *
 * `.buho` is Buho's own, a session saved from here (see `session.ts`).
 */
const BINARY =
    /\.(fit|xlsx|buho)$|\.(fit|gpx|tcx|json)\.gz$|\.xml$|(^|\/)Photos\.sqlite(-wal)?$|(\.db|(^|\/)3d0d7e5fb2ce288813306e4d4636395e047a3d28)(-wal)?$/i;
const ZIP = /\.zip$/i;

const isOpenable = (name: string) =>
    READABLE.test(name) || BINARY.test(name) || READ_CSV.test(name);

/** Guard against a pathological archive eating the tab. */
const MAX_ENTRIES = 100_000;

function basename(path: string): string {
    const parts = path.split('/');
    return parts[parts.length - 1] || path;
}

function fileEntry(file: File, path: string): ImportEntry {
    return {
        path,
        name: basename(path),
        // `slice` cuts bytes while the decoder expects UTF-8, so a character
        // straddling the cut yields U+FFFD. Harmless — the head is sniffed for
        // structure, never parsed.
        peek: (length) => file.slice(0, length).text(),
        text: () => file.text(),
        bytes: async () => new Uint8Array(await file.arrayBuffer()),
        chunks: () => fileChunks(file),
    };
}

/** How much of a loose file is read at a time, when it is read in pieces. */
const PIECE_BYTES = 4 * 1024 * 1024;

async function* fileChunks(file: File): AsyncGenerator<Uint8Array> {
    for (let at = 0; at < file.size; at += PIECE_BYTES) {
        yield new Uint8Array(await file.slice(at, at + PIECE_BYTES).arrayBuffer());
    }
}

/** The first `length` characters of a text read in pieces, and no more pieces than that takes. */
async function headOf(chunks: Chunks, length: number): Promise<string> {
    const decoder = new TextDecoder();
    let head = '';
    for await (const chunk of chunks) {
        // Four bytes is the longest character, so a piece this long is always enough;
        // the few more are for a byte-order mark.
        head += decoder.decode(chunk.subarray(0, length * 4 + 4), { stream: true });
        if (head.length >= length) break;
    }
    return head.slice(0, length);
}

function memberEntry(member: ZipMember, path: string, archive: string): ImportEntry {
    return {
        path,
        name: basename(path),
        archive,
        peek: (length) => headOf(member.chunks(), length),
        text: async () => new TextDecoder().decode(await collect(member.chunks())),
        bytes: () => collect(member.chunks()),
        chunks: () => member.chunks(),
    };
}

/**
 * How deep to follow zips inside zips.
 *
 * Garmin's export is a zip whose entire raw payload is a second zip of ~10k `.fit`
 * files. Apple's goes one further, with the music library zipped again inside its
 * second one. The bound is there so a zip bomb can't turn one drop into unbounded
 * work.
 */
const MAX_ZIP_DEPTH = 3;

async function expandZip(
    zip: Blob,
    /** The zip's own name, without the extension. */
    archive: string,
    prefix: string,
    depth: number,
    out: ImportEntry[]
): Promise<void> {
    for (const member of await openZip(zip)) {
        if (out.length >= MAX_ENTRIES) return;
        const path = prefix + member.path;
        const nested = ZIP.test(path);
        if (nested ? depth >= MAX_ZIP_DEPTH : !isOpenable(path)) continue;
        if (member.unreadable) throw new UnreadableMember(member.unreadable);

        if (nested) {
            const name = basename(path).replace(ZIP, '');
            await expandZip(await member.blob(), name, `${path}/`, depth + 1, out);
        } else {
            out.push(memberEntry(member, path, archive));
        }
    }
}

/** A zip that is whole, holding a file Buho has no way to read. */
class UnreadableMember extends Error {
    constructor(readonly why: 'password' | 'compression') {
        super(`Unreadable zip member: ${why}`);
    }
}

/**
 * Expand one zip into entries, keeping each file's path inside the archive.
 *
 * Only the archive's directory is read here, each file when its parser asks for
 * it, so there is no size past which an archive is refused.
 *
 * Fails loudly rather than partially: a half-read export looks like a working
 * import with messages mysteriously missing, which is far worse than an error.
 */
export async function entriesFromZip(file: File): Promise<ImportEntry[]> {
    const entries: ImportEntry[] = [];
    try {
        await expandZip(file, file.name.replace(ZIP, ''), '', 1, entries);
    } catch (error) {
        if (error instanceof UnreadableMember) {
            const why =
                error.why === 'password'
                    ? 'is protected by a password'
                    : "is compressed in a way browsers can't read";
            throw new ImportError(
                'zip-unsupported',
                `"${file.name}" ${why}. Unzip it on your computer, then use "Choose a folder".`
            );
        }
        console.error(`Could not open "${file.name}":`, error);
        throw new ImportError(
            'zip-damaged',
            `"${file.name}" couldn't be opened: it may be damaged, not fully downloaded, or not a zip. Download it again, or unzip it on your computer and use "Choose a folder".`
        );
    }
    return entries;
}

/**
 * Turn a FileList (loose files, or a folder picked with `webkitdirectory`) into
 * entries. Zips found among them are expanded — dropping a folder that still
 * holds the downloaded archive is the common case, not an edge one.
 */
export async function entriesFromFileList(files: ArrayLike<File>): Promise<ImportEntry[]> {
    const entries: ImportEntry[] = [];

    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        // `webkitRelativePath` is set by the folder picker and carries the path
        // inside the chosen directory; a lone file only has its name.
        const path =
            (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;

        if (ZIP.test(file.name)) {
            entries.push(...(await entriesFromZip(file)));
        } else if (isOpenable(file.name)) {
            entries.push(fileEntry(file, path));
        }
    }
    return entries;
}

// --- Drag and drop ---------------------------------------------------------

async function walkEntry(entry: FileSystemEntryLike, out: ImportEntry[]): Promise<void> {
    if (out.length >= MAX_ENTRIES) return;

    if (entry.isFile) {
        const file = await readFile(entry);
        if (!file) return;
        // `fullPath` starts with "/"; strip it so paths match the zip/folder ones.
        const path = (entry.fullPath || entry.name).replace(/^\//, '');
        if (ZIP.test(file.name)) {
            out.push(...(await entriesFromZip(file)));
        } else if (isOpenable(file.name)) {
            out.push(fileEntry(file, path));
        }
        return;
    }

    if (entry.isDirectory) {
        if (PHOTOS_LIBRARY.test(entry.name)) {
            await walkPhotosLibrary(entry, out);
            return;
        }
        for (const child of await readAllChildren(entry)) {
            await walkEntry(child, out);
        }
    }
}

/** An Apple Photos library: a folder the Finder shows as a single file. */
const PHOTOS_LIBRARY = /\.photoslibrary$/i;

/**
 * Read only the database of a dropped Photos library.
 *
 * The library holds every original and every thumbnail as well, often tens of
 * thousands of files — walking them all would take minutes and hit
 * {@link MAX_ENTRIES} before reaching the one folder that matters. Everything
 * the import reads is in `database/`, so that is the only folder opened. The
 * library itself is kept in memory for the session, so the previews of the
 * photos on screen can be read from it one at a time (see `previews.ts`).
 */
async function walkPhotosLibrary(library: FileSystemEntryLike, out: ImportEntry[]): Promise<void> {
    const before = out.length;
    const database = (await readAllChildren(library)).find(
        (child) => child.isDirectory && child.name === 'database'
    );
    for (const child of database ? await readAllChildren(database) : []) {
        if (child.isFile && BINARY.test(child.name)) await walkEntry(child, out);
    }
    // Every library has a database. Finding none means the folder could not be
    // listed, which is what macOS does to an app it has not let into Photos —
    // a browser reading entries gets an error, swallowed by `readAllChildren`.
    if (out.length === before) {
        throw new ImportError(
            'library-blocked',
            `Buho couldn't open "${library.name}": macOS keeps a Photos library closed to other apps. In the Finder, right-click the library, choose Show Package Contents, open the database folder and drop Photos.sqlite here (with Photos.sqlite-wal, if it is there).`
        );
    }
    rememberLibrary(library);
}

/**
 * What a drop yielded, captured synchronously. Reading it is deferred so the
 * caller can do that inside its own error handling — expanding a zip can fail,
 * and that failure has to reach the user rather than become an unhandled
 * rejection.
 */
export interface DropContents {
    read(): Promise<ImportEntry[]>;
}

/**
 * Grab a drop's roots. **Must be called synchronously from the drop handler**:
 * `DataTransfer.items` is emptied as soon as the handler yields, so waiting for
 * an await would find nothing there.
 *
 * Folders are walked recursively via `webkitGetAsEntry`; browsers that don't
 * expose it fall back to the flat `DataTransfer.files`, which still handles
 * dropped zips and loose files. The DOM lib types the entries as
 * `FileSystemEntry`, whose recursive reading API is only partly declared —
 * hence the local structural type.
 */
export function collectDrop(dataTransfer: DataTransfer): DropContents {
    const roots = Array.from(dataTransfer.items ?? [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.webkitGetAsEntry?.() as unknown as FileSystemEntryLike | null)
        .filter((entry): entry is FileSystemEntryLike => entry != null);

    const files = Array.from(dataTransfer.files ?? []);

    return roots.length === 0
        ? { read: () => entriesFromFileList(files) }
        : { read: () => readRoots(roots) };
}

/** The same, for one folder picked rather than dropped. */
export function collectFolder(root: FileSystemEntryLike): DropContents {
    return { read: () => readRoots([root]) };
}

async function readRoots(roots: FileSystemEntryLike[]): Promise<ImportEntry[]> {
    const out: ImportEntry[] = [];
    for (const root of roots) await walkEntry(root, out);
    return out;
}
