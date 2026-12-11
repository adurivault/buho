/**
 * The browser's entries for dropped files and folders (`webkitGetAsEntry`),
 * read through callbacks. The DOM lib types them as `FileSystemEntry`, whose
 * recursive reading API is only partly declared — hence the local structural
 * type, which the tests can also fake.
 */

export interface FileSystemEntryLike {
    isFile: boolean;
    isDirectory: boolean;
    fullPath: string;
    name: string;
    file?(cb: (file: File) => void, err: (e: unknown) => void): void;
    createReader?(): {
        readEntries(cb: (entries: FileSystemEntryLike[]) => void, err: (e: unknown) => void): void;
    };
}

export function readFile(entry: FileSystemEntryLike): Promise<File | null> {
    return new Promise((resolve) => {
        entry.file?.(
            (file) => resolve(file),
            () => resolve(null)
        );
    });
}

/**
 * A directory reader returns its children in batches and signals the end with an
 * empty batch — reading it once only gets the first ~100 entries.
 */
export function readAllChildren(entry: FileSystemEntryLike): Promise<FileSystemEntryLike[]> {
    const reader = entry.createReader?.();
    if (!reader) return Promise.resolve([]);

    return new Promise((resolve) => {
        const all: FileSystemEntryLike[] = [];
        const readBatch = () => {
            reader.readEntries(
                (batch) => {
                    if (batch.length === 0) {
                        resolve(all);
                        return;
                    }
                    all.push(...batch);
                    readBatch();
                },
                () => resolve(all)
            );
        };
        readBatch();
    });
}
