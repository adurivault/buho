import { afterEach, describe, expect, it } from 'vitest';
import type { FileSystemEntryLike } from '#lib/data/import/fsEntries.ts';
import { forgetLibraries, libraryCount, previewFile, rememberLibrary } from './previews';

/**
 * A dropped folder, faked from a list of file paths and sizes, read through
 * the same callbacks as the browser's entries.
 */
function folderOf(name: string, files: Record<string, number>): FileSystemEntryLike {
    type Node = { dirs: Map<string, Node>; files: Map<string, number> };
    const root: Node = { dirs: new Map(), files: new Map() };
    for (const [path, size] of Object.entries(files)) {
        const parts = path.split('/');
        let node = root;
        for (const part of parts.slice(0, -1)) {
            if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: new Map() });
            node = node.dirs.get(part)!;
        }
        node.files.set(parts[parts.length - 1], size);
    }
    const dirEntry = (dirName: string, node: Node, path: string): FileSystemEntryLike => ({
        isFile: false,
        isDirectory: true,
        name: dirName,
        fullPath: path,
        createReader() {
            let done = false;
            return {
                readEntries(cb) {
                    if (done) return cb([]);
                    done = true;
                    cb([
                        ...[...node.dirs].map(([n, child]) => dirEntry(n, child, `${path}/${n}`)),
                        ...[...node.files].map(([n, size]) => fileEntry(n, size, `${path}/${n}`)),
                    ]);
                },
            };
        },
    });
    const fileEntry = (fileName: string, size: number, path: string): FileSystemEntryLike => ({
        isFile: true,
        isDirectory: false,
        name: fileName,
        fullPath: path,
        file: (cb) => cb(new File([new Uint8Array(size)], fileName)),
    });
    return dirEntry(name, root, `/${name}`);
}

const UUID = 'A1B2C3D4-0000-4000-8000-000000000001';
const OTHER = 'B9B9B9B9-0000-4000-8000-000000000002';

afterEach(() => forgetLibraries());

describe('previews from a dropped library', () => {
    it('has none until a library is dropped whole', async () => {
        expect(libraryCount()).toBe(0);
        expect(await previewFile(UUID, 'small')).toBeNull();
    });

    it('takes the masters thumbnail when small, the biggest rendering when large', async () => {
        rememberLibrary(
            folderOf('Photos Library.photoslibrary', {
                [`resources/derivatives/A/${UUID}_1_105_c.jpeg`]: 300,
                [`resources/derivatives/A/${UUID}_1_102_o.jpeg`]: 900,
                [`resources/derivatives/A/${UUID}_1_100_a.mov`]: 5000,
                [`resources/derivatives/masters/A/${UUID}_4_5005_c.jpeg`]: 40,
                [`resources/derivatives/B/${OTHER}_1_105_c.jpeg`]: 200,
            })
        );
        expect((await previewFile(UUID, 'small'))?.name).toBe(`${UUID}_4_5005_c.jpeg`);
        expect((await previewFile(UUID, 'large'))?.name).toBe(`${UUID}_1_102_o.jpeg`);
        // No masters thumbnail: the smallest rendering stands in.
        expect((await previewFile(OTHER, 'small'))?.name).toBe(`${OTHER}_1_105_c.jpeg`);
    });

    it('prefers what every browser decodes over HEIC', async () => {
        rememberLibrary(
            folderOf('L.photoslibrary', {
                [`resources/derivatives/A/${UUID}_1_105_c.heic`]: 100,
                [`resources/derivatives/A/${UUID}_1_102_o.jpeg`]: 900,
            })
        );
        expect((await previewFile(UUID, 'small'))?.name).toBe(`${UUID}_1_102_o.jpeg`);
    });

    it('finds nothing for a picture with no preview, and lets go of the library', async () => {
        rememberLibrary(folderOf('L.photoslibrary', { 'database/Photos.sqlite': 10 }));
        expect(libraryCount()).toBe(1);
        expect(await previewFile(UUID, 'large')).toBeNull();
        forgetLibraries();
        expect(libraryCount()).toBe(0);
    });

    it('remembers the same library once', () => {
        const library = folderOf('L.photoslibrary', {});
        rememberLibrary(library);
        rememberLibrary(library);
        expect(libraryCount()).toBe(1);
    });
});
