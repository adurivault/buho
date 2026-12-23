import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { collectDrop, entriesFromZip, entriesFromFileList } from './entries';

const zipFile = (name: string, bytes: Uint8Array) => new File([bytes as unknown as BlobPart], name);

/** Where a four-byte signature is, searching backwards from the end. */
function findSignature(bytes: Uint8Array, signature: number): number {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = bytes.length - 4;
    while (at >= 0 && data.getUint32(at, true) !== signature) at--;
    return at;
}

describe('entriesFromZip', () => {
    it('names the file that is no zip, and says what to do', async () => {
        const file = zipFile('notazip.zip', new Uint8Array([1, 2, 3]));
        await expect(entriesFromZip(file)).rejects.toMatchObject({ code: 'zip-damaged' });
        await expect(entriesFromZip(file)).rejects.toThrow(/notazip\.zip/);
        await expect(entriesFromZip(file)).rejects.toThrow(/Choose a folder/);
    });

    it('refuses a zip cut short by a download that stopped', async () => {
        const zip = new JSZip();
        zip.file('messages/inbox/alice_1/message_1.json', '{"messages":[]}');
        const bytes = await zip.generateAsync({ type: 'uint8array' });

        await expect(
            entriesFromZip(zipFile('half.zip', bytes.subarray(0, bytes.length - 30)))
        ).rejects.toMatchObject({ code: 'zip-damaged' });
    });

    it('says when a zip is behind a password', async () => {
        const zip = new JSZip();
        zip.file('message_1.json', '{"messages":[]}');
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        // The directory's flags, eight bytes into its one entry.
        bytes[findSignature(bytes, 0x02014b50) + 8] |= 1;

        await expect(entriesFromZip(zipFile('locked.zip', bytes))).rejects.toThrow(
            /locked\.zip" is protected by a password/
        );
    });

    it('reads a normal archive, keeping paths and skipping attachments', async () => {
        const zip = new JSZip();
        zip.file('messages/inbox/alice_1/message_1.json', '{"messages":[]}');
        zip.file('messages/inbox/alice_1/photos/a.jpg', 'binary');
        const bytes = await zip.generateAsync({ type: 'uint8array' });

        const entries = await entriesFromZip(zipFile('ok.zip', bytes));

        expect(entries.map((e) => e.path)).toEqual(['messages/inbox/alice_1/message_1.json']);
        expect(await entries[0].text()).toBe('{"messages":[]}');
    });

    it('remembers which zip each file came out of, the nearest one', async () => {
        const inner = new JSZip();
        inner.file('_chat.txt', 'hello');
        const outer = new JSZip();
        outer.file('_chat.txt', 'hello');
        outer.file('WhatsApp Chat - Alice.zip', await inner.generateAsync({ type: 'uint8array' }));
        const bytes = await outer.generateAsync({ type: 'uint8array' });

        const entries = await entriesFromZip(zipFile('WhatsApp Chat - Bob.zip', bytes));

        expect(entries.map((e) => e.archive)).toEqual([
            'WhatsApp Chat - Bob',
            'WhatsApp Chat - Alice',
        ]);
    });

    it('peeks at a zip member without holding it', async () => {
        const zip = new JSZip();
        zip.file('messages/inbox/alice_1/message_1.json', '{"messages":[],"padding":"xxxxxxxx"}');
        const bytes = await zip.generateAsync({ type: 'uint8array' });

        const [entry] = await entriesFromZip(zipFile('ok.zip', bytes));

        expect(await entry.peek(12)).toBe('{"messages":');
        // Nothing was memoized along the way: the full read still works, and the
        // peek result is not what comes back.
        expect(await entry.text()).toBe('{"messages":[],"padding":"xxxxxxxx"}');
    });

    it('opens binary formats a parser can read', async () => {
        const zip = new JSZip();
        zip.file('UploadedFiles/jules.marin_123.fit', new Uint8Array([0x0e, 0x10, 0x9c, 0x08]));
        zip.file('UploadedFiles/photo.jpg', 'not for us');
        const bytes = await zip.generateAsync({ type: 'uint8array' });

        const entries = await entriesFromZip(zipFile('garmin.zip', bytes));

        expect(entries.map((e) => e.name)).toEqual(['jules.marin_123.fit']);
        expect(Array.from(await entries[0].bytes())).toEqual([0x0e, 0x10, 0x9c, 0x08]);
    });

    it('opens JSON lines and the Messages database, by either of its names', async () => {
        const backup = '3d0d7e5fb2ce288813306e4d4636395e047a3d28';
        const zip = new JSZip();
        zip.file('points/2025/2025-04.jsonl', '{"timestamp":1743609600}');
        zip.file('Messages/chat.db', new Uint8Array([0x53, 0x51]));
        zip.file('Messages/chat.db-wal', new Uint8Array([0x37, 0x7f]));
        zip.file(`Backup/3d/${backup}`, new Uint8Array([0x53, 0x51]));
        zip.file('Backup/3d/3d1a0f', 'some other file of the phone');
        const bytes = await zip.generateAsync({ type: 'uint8array' });

        const entries = await entriesFromZip(zipFile('all.zip', bytes));

        expect(entries.map((e) => e.name).sort()).toEqual(
            ['2025-04.jsonl', 'chat.db', 'chat.db-wal', backup].sort()
        );
    });

    /**
     * A Garmin export is a zip whose entire raw payload is a second zip of ~10k
     * `.fit` files. Stopping at the outer archive yields no entries at all, which
     * reads to the user as "nothing recognised in your export".
     */
    it('follows a zip nested inside a zip', async () => {
        const inner = new JSZip();
        inner.file('jules.marin_123.fit', new Uint8Array([0x0e, 0x10]));
        inner.file('jules.marin_456.fit', new Uint8Array([0x0e, 0x10]));
        const innerBytes = await inner.generateAsync({ type: 'uint8array' });

        const outer = new JSZip();
        outer.file('DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip', innerBytes);
        outer.file('DI_CONNECT/DI-Connect-Wellness/sleep.json', '[]');
        const outerBytes = await outer.generateAsync({ type: 'uint8array' });

        const entries = await entriesFromZip(zipFile('garmin.zip', outerBytes));

        expect(entries.map((e) => e.name).sort()).toEqual([
            'jules.marin_123.fit',
            'jules.marin_456.fit',
            'sleep.json',
        ]);
        // The nested archive stays in the path, so a parser can still tell where
        // a file came from.
        const fit = entries.find((e) => e.name === 'jules.marin_123.fit');
        expect(fit?.path).toBe(
            'DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip/jules.marin_123.fit'
        );
    });

    it('stops following zips before they can nest without bound', async () => {
        const deepest = new JSZip();
        deepest.file('buried.fit', new Uint8Array([0x0e]));

        const lower = new JSZip();
        lower.file('level4.zip', await deepest.generateAsync({ type: 'uint8array' }));

        const middle = new JSZip();
        middle.file('level3.zip', await lower.generateAsync({ type: 'uint8array' }));

        const outer = new JSZip();
        outer.file('level2.zip', await middle.generateAsync({ type: 'uint8array' }));
        const bytes = await outer.generateAsync({ type: 'uint8array' });

        const entries = await entriesFromZip(zipFile('level1.zip', bytes));

        expect(entries).toEqual([]);
    });

    it('surfaces the failure rather than importing a partial export', async () => {
        // A half-read export looks like a working import with messages missing,
        // which is worse than an error — so one bad zip fails the whole drop.
        const good = new JSZip();
        good.file('messages/inbox/alice_1/message_1.json', '{"messages":[]}');
        const bytes = await good.generateAsync({ type: 'uint8array' });

        await expect(
            entriesFromFileList([
                zipFile('ok.zip', bytes),
                zipFile('broken.zip', bytes.subarray(0, 40)),
            ])
        ).rejects.toThrow(/broken\.zip/);
    });
});

// --- A dropped Apple Photos library -----------------------------------------

/** What `webkitGetAsEntry` hands back, enough of it for the walk. */
interface FakeEntry {
    isFile: boolean;
    isDirectory: boolean;
    name: string;
    fullPath: string;
    file?(cb: (file: File) => void): void;
    createReader?(): { readEntries(cb: (batch: FakeEntry[]) => void, err: () => void): void };
}

/** A folder tree from `{ name: children | bytes }`; `null` children refuse to be listed. */
function fakeTree(name: string, children: Record<string, unknown> | null, parent = ''): FakeEntry {
    const fullPath = `${parent}/${name}`;
    const listed = children
        ? Object.entries(children).map(([child, value]) =>
              value instanceof Uint8Array
                  ? {
                        isFile: true,
                        isDirectory: false,
                        name: child,
                        fullPath: `${fullPath}/${child}`,
                        file: (cb: (file: File) => void) =>
                            cb(new File([value as unknown as BlobPart], child)),
                    }
                  : fakeTree(child, value as Record<string, unknown> | null, fullPath)
          )
        : null;
    return {
        isFile: false,
        isDirectory: true,
        name,
        fullPath,
        createReader: () => {
            let done = false;
            return {
                readEntries: (cb, err) => {
                    // macOS refusing the folder: the browser reports an error.
                    if (!listed) return err();
                    const batch = done ? [] : listed;
                    done = true;
                    cb(batch);
                },
            };
        },
    };
}

function dropOf(root: FakeEntry): DataTransfer {
    return {
        items: [{ kind: 'file', webkitGetAsEntry: () => root }],
        files: [],
    } as unknown as DataTransfer;
}

describe('collectDrop — an Apple Photos library', () => {
    it('opens only the database, not the originals', async () => {
        const library = fakeTree('Photos Library.photoslibrary', {
            database: {
                'Photos.sqlite': new Uint8Array([1]),
                'Photos.sqlite-wal': new Uint8Array([2]),
                'Photos.sqlite-shm': new Uint8Array([3]),
            },
            originals: { '0': { 'A.heic': new Uint8Array([4]) } },
            resources: { 'derivatives.json': new Uint8Array([5]) },
        });
        const entries = await collectDrop(dropOf(library)).read();
        expect(entries.map((entry) => entry.path)).toEqual([
            'Photos Library.photoslibrary/database/Photos.sqlite',
            'Photos Library.photoslibrary/database/Photos.sqlite-wal',
        ]);
    });

    it('says what to do when macOS keeps the library closed', async () => {
        const read = collectDrop(dropOf(fakeTree('Photos Library.photoslibrary', null))).read();
        await expect(read).rejects.toMatchObject({ code: 'library-blocked' });
        await expect(
            collectDrop(dropOf(fakeTree('Photos Library.photoslibrary', null))).read()
        ).rejects.toThrow(/Show Package Contents/);
    });
});
