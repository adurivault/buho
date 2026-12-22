import { afterEach, describe, expect, it, vi } from 'vitest';
import { canPickFolder, pickFolder, type FolderHandleLike } from './folderPicker';

type Tree = { [name: string]: Tree | string };

/** A folder as the File System Access API hands it over. */
function folder(name: string, tree: Tree): FolderHandleLike {
    return {
        kind: 'directory',
        name,
        async *values() {
            for (const [child, value] of Object.entries(tree)) {
                yield typeof value === 'string'
                    ? {
                          kind: 'file' as const,
                          name: child,
                          getFile: async () => new File([value], child),
                      }
                    : folder(child, value);
            }
        },
    };
}

const choosing = (answer: () => Promise<FolderHandleLike>) => {
    const picker = vi.fn(answer);
    vi.stubGlobal('showDirectoryPicker', picker);
    return picker;
};

describe('folderPicker', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('is only there where the browser has a folder picker of its own', () => {
        expect(canPickFolder()).toBe(false);
        choosing(async () => folder('export', {}));
        expect(canPickFolder()).toBe(true);
    });

    it('asks to read, never to write', async () => {
        const picker = choosing(async () => folder('export', {}));
        await pickFolder();
        expect(picker).toHaveBeenCalledWith({ mode: 'read' });
    });

    // The paths are what tells Instagram from Messenger, so they have to be the
    // ones a dropped folder gives.
    it('reads the folder down, with the paths a dropped one has', async () => {
        choosing(async () =>
            folder('instagram-export', {
                empty: {},
                messages: { inbox: { sam: { 'message_1.json': '{"messages":[]}', 'a.jpg': 'x' } } },
                'notes.txt': 'hello',
            })
        );
        const entries = await (await pickFolder())!.read();
        expect(entries.map((entry) => entry.path)).toEqual([
            'instagram-export/messages/inbox/sam/message_1.json',
            'instagram-export/notes.txt',
        ]);
        expect(await entries[1].text()).toBe('hello');
    });

    it('gives nothing when the picker is closed without choosing', async () => {
        choosing(() => Promise.reject(new DOMException('Cancelled', 'AbortError')));
        expect(await pickFolder()).toBeNull();
    });

    it('lets any other failure through', async () => {
        choosing(() => Promise.reject(new DOMException('Not here', 'SecurityError')));
        await expect(pickFolder()).rejects.toThrow('Not here');
    });
});
