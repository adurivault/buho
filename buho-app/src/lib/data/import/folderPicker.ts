import { collectFolder, type DropContents } from './entries';
import type { FileSystemEntryLike } from './fsEntries';

/**
 * Picking a folder without the browser calling it an upload.
 *
 * A `webkitdirectory` input makes Chrome ask "Upload 1,204 files to this site?",
 * which is false here and alarming: nothing leaves the tab. The File System
 * Access API asks to let the site *view* the folder instead, which is what
 * happens. Only Chromium has it, so everywhere else the input stays.
 */

interface FileHandleLike {
    kind: 'file';
    name: string;
    getFile(): Promise<File>;
}

export interface FolderHandleLike {
    kind: 'directory';
    name: string;
    values(): AsyncIterable<FileHandleLike | FolderHandleLike>;
}

type FolderPicker = (options: { mode: 'read' }) => Promise<FolderHandleLike>;

const picker = (): FolderPicker | undefined =>
    (window as unknown as { showDirectoryPicker?: FolderPicker }).showDirectoryPicker;

export const canPickFolder = (): boolean => picker() !== undefined;

/** A handle in the shape of a dropped entry, so both are walked by the same code. */
function asEntry(handle: FileHandleLike | FolderHandleLike, parent: string): FileSystemEntryLike {
    const fullPath = `${parent}/${handle.name}`;
    const base = { name: handle.name, fullPath };

    if (handle.kind === 'file') {
        return {
            ...base,
            isFile: true,
            isDirectory: false,
            file: (done, fail) => void handle.getFile().then(done, fail),
        };
    }

    return {
        ...base,
        isFile: false,
        isDirectory: true,
        createReader: () => {
            let read = false;
            return {
                readEntries: (done, fail) => {
                    // One batch with everything, then the empty one that ends it.
                    if (read) return done([]);
                    read = true;
                    void listFolder(handle, fullPath).then(done, fail);
                },
            };
        },
    };
}

async function listFolder(
    folder: FolderHandleLike,
    fullPath: string
): Promise<FileSystemEntryLike[]> {
    const children: FileSystemEntryLike[] = [];
    for await (const child of folder.values()) children.push(asEntry(child, fullPath));
    return children;
}

/**
 * Ask for a folder. **Must be called straight from the click**, like any picker.
 * Null when it was closed without choosing one.
 */
export async function pickFolder(): Promise<DropContents | null> {
    try {
        // Called on `window`: the browser refuses it on anything else.
        const handle = await picker()!.call(window, { mode: 'read' });
        return collectFolder(asEntry(handle, ''));
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return null;
        throw error;
    }
}
