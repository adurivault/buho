import { inflateChunks } from './inflate';

/**
 * Reading a zip where it lies, without ever holding it.
 *
 * A zip ends with a directory: every member's name, size and position. Only that
 * is read to open one; a member's bytes are then read from the file, and
 * inflated, when somebody asks for them. So an archive's size stops mattering,
 * which a library that unpacks the whole of it into memory cannot offer: a
 * Takeout or a Messenger history runs to several gigabytes.
 *
 * Covers what exports use: stored and deflated members, and the 64-bit fields
 * an archive needs past 4 GB or 65,535 files. A member behind a password or
 * another compression says so ({@link ZipMember.unreadable}).
 */

const LOCAL_HEADER = 0x04034b50;
const DIRECTORY_ENTRY = 0x02014b50;
const DIRECTORY_END = 0x06054b50;
const DIRECTORY_END_64 = 0x06064b50;
const DIRECTORY_END_64_LOCATOR = 0x07064b50;

const LOCAL_HEADER_BYTES = 30;
const DIRECTORY_ENTRY_BYTES = 46;
const DIRECTORY_END_BYTES = 22;
const LOCATOR_BYTES = 20;
/** The directory's end is followed by a comment of at most this many bytes. */
const MAX_COMMENT_BYTES = 0xffff;

const STORED = 0;
const DEFLATED = 8;

/** What a 32-bit field holds when its real value is in the 64-bit extra field. */
const IN_ZIP64 = 0xffffffff;

/** How much of a large member is read at a time. */
const PIECE_BYTES = 4 * 1024 * 1024;

/** One file of a zip. */
export interface ZipMember {
    /** Its path inside the archive. */
    path: string;
    /** Why it cannot be read here, when the archive itself is whole. */
    unreadable: 'password' | 'compression' | null;
    /** Its bytes, a piece at a time. */
    chunks(): AsyncIterable<Uint8Array>;
    /** Its bytes as a file of its own, for a zip found inside a zip. */
    blob(): Promise<Blob>;
}

async function read(file: Blob, from: number, to: number): Promise<Uint8Array> {
    return new Uint8Array(await file.slice(from, to).arrayBuffer());
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** A 64-bit field as a number: past 2^53 a file does not exist. */
const uint64 = (data: DataView, at: number) => Number(data.getBigUint64(at, true));

/** Where the directory is, and how many files it lists. */
interface Directory {
    start: number;
    size: number;
    entries: number;
    /** Bytes standing before the archive itself, which its positions do not count. */
    shift: number;
}

async function findDirectory(file: Blob): Promise<Directory> {
    const tailStart = Math.max(0, file.size - DIRECTORY_END_BYTES - MAX_COMMENT_BYTES);
    const tail = await read(file, tailStart, file.size);
    const data = view(tail);

    let end = tail.length - DIRECTORY_END_BYTES;
    while (end >= 0 && data.getUint32(end, true) !== DIRECTORY_END) end--;
    if (end < 0) throw new Error('Not a zip: no directory at the end');

    const entries = data.getUint16(end + 10, true);
    const size = data.getUint32(end + 12, true);
    const offset = data.getUint32(end + 16, true);

    const locator = end - LOCATOR_BYTES;
    if (locator >= 0 && data.getUint32(locator, true) === DIRECTORY_END_64_LOCATOR) {
        const at = uint64(data, locator + 8);
        const end64 = await read(file, at, at + 56);
        if (end64.length === 56 && view(end64).getUint32(0, true) === DIRECTORY_END_64) {
            const fields = view(end64);
            return {
                entries: uint64(fields, 32),
                size: uint64(fields, 40),
                start: uint64(fields, 48),
                shift: 0,
            };
        }
    }

    const start = tailStart + end - size;
    return { entries, size, start, shift: start - offset };
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const latin1 = new TextDecoder('latin1');

/**
 * A member's name. The flag that says UTF-8 is not to be trusted when it is off:
 * macOS writes UTF-8 without setting it.
 */
function readName(bytes: Uint8Array): string {
    try {
        return utf8.decode(bytes);
    } catch {
        return latin1.decode(bytes);
    }
}

/** What the directory says of one file. */
interface Entry {
    path: string;
    encrypted: boolean;
    method: number;
    /** Its size in the archive. */
    compressed: number;
    /** Where its own header starts. */
    offset: number;
    /** Name and extra field, as the directory has them: about what precedes the data. */
    headerRest: number;
}

function readDirectory(bytes: Uint8Array, { entries, shift }: Directory): Entry[] {
    const data = view(bytes);
    const found: Entry[] = [];

    let at = 0;
    for (let i = 0; i < entries; i++) {
        if (
            at + DIRECTORY_ENTRY_BYTES > bytes.length ||
            data.getUint32(at, true) !== DIRECTORY_ENTRY
        ) {
            throw new Error('Damaged zip: its directory stops short');
        }
        const nameLength = data.getUint16(at + 28, true);
        const extraLength = data.getUint16(at + 30, true);
        const commentLength = data.getUint16(at + 32, true);
        const nameStart = at + DIRECTORY_ENTRY_BYTES;
        const extraStart = nameStart + nameLength;

        let compressed = data.getUint32(at + 20, true);
        let size = data.getUint32(at + 24, true);
        let offset = data.getUint32(at + 42, true);

        // The 64-bit extra field holds, in this order, only the values that did
        // not fit in the fields above.
        for (let extra = extraStart; extra + 4 <= extraStart + extraLength;) {
            const id = data.getUint16(extra, true);
            const length = data.getUint16(extra + 2, true);
            if (id === 0x0001) {
                let field = extra + 4;
                const next = () => {
                    const value = uint64(data, field);
                    field += 8;
                    return value;
                };
                if (size === IN_ZIP64) size = next();
                if (compressed === IN_ZIP64) compressed = next();
                if (offset === IN_ZIP64) offset = next();
            }
            extra += 4 + length;
        }

        found.push({
            path: readName(bytes.subarray(nameStart, extraStart)),
            encrypted: (data.getUint16(at + 8, true) & 1) === 1,
            method: data.getUint16(at + 10, true),
            compressed,
            offset: offset + shift,
            headerRest: nameLength + extraLength,
        });
        at = extraStart + extraLength + commentLength;
    }
    return found;
}

/** Where a member's data starts, from its own header: only that one says for sure. */
function dataStart(header: Uint8Array, offset: number): number {
    const data = view(header);
    if (header.length < LOCAL_HEADER_BYTES || data.getUint32(0, true) !== LOCAL_HEADER) {
        throw new Error('Damaged zip: a file is not where the directory says');
    }
    return offset + LOCAL_HEADER_BYTES + data.getUint16(26, true) + data.getUint16(28, true);
}

/** A member as it lies in the file, compressed or not. */
async function* rawChunks(file: Blob, entry: Entry): AsyncGenerator<Uint8Array> {
    const { offset, compressed } = entry;

    // A small member in one read, its header included: a Garmin export holds ten
    // thousand of them. The header's extra field can be a little longer than the
    // directory's copy, hence the slack.
    const guess = LOCAL_HEADER_BYTES + entry.headerRest + 64;
    const small = compressed <= PIECE_BYTES;
    const head = await read(file, offset, offset + guess + (small ? compressed : 0));
    const start = dataStart(head, offset);
    const end = start + compressed;
    if (end > file.size) throw new Error('Damaged zip: a file runs past its end');

    if (end - offset <= head.length) {
        yield head.subarray(start - offset, end - offset);
        return;
    }
    for (let at = start; at < end; at += PIECE_BYTES) {
        yield await read(file, at, Math.min(end, at + PIECE_BYTES));
    }
}

/** How much of a nested zip is held before it is handed over to the browser. */
const BLOB_PART_BYTES = 64 * 1024 * 1024;

/**
 * The bytes as a Blob, handed over in parts: a browser keeps a Blob outside the
 * page's memory, and on the disk when it is large.
 */
async function toBlob(chunks: AsyncIterable<Uint8Array>): Promise<Blob> {
    const parts: Blob[] = [];
    let held: Uint8Array[] = [];
    let bytes = 0;
    const flush = () => {
        parts.push(new Blob(held as unknown as BlobPart[]));
        held = [];
        bytes = 0;
    };
    for await (const chunk of chunks) {
        held.push(chunk);
        bytes += chunk.length;
        if (bytes >= BLOB_PART_BYTES) flush();
    }
    flush();
    return new Blob(parts);
}

/**
 * The files of a zip, in directory order. Folders are left out.
 *
 * @throws When the file is not a zip, or is one whose directory is damaged.
 */
export async function openZip(file: Blob): Promise<ZipMember[]> {
    const directory = await findDirectory(file);
    const { start, size } = directory;
    if (start < 0 || start + size > file.size) {
        throw new Error('Damaged zip: its directory is not where it says');
    }
    const entries = readDirectory(await read(file, start, start + size), directory);

    return entries
        .filter(({ path }) => !path.endsWith('/'))
        .map((entry) => {
            const { path, encrypted, method } = entry;
            const chunks = () =>
                method === STORED
                    ? rawChunks(file, entry)
                    : inflateChunks(rawChunks(file, entry), 'deflate-raw');
            return {
                path,
                unreadable: encrypted
                    ? 'password'
                    : method === STORED || method === DEFLATED
                      ? null
                      : 'compression',
                chunks,
                blob: () => toBlob(chunks()),
            };
        });
}
