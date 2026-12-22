import { fireEvent, render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DropZone from './DropZone.svelte';
import { pickFile } from './pickFile.testing.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

/**
 * A drop zone that looks like one and imports nothing is worse than no zone at
 * all: the page's last instruction points at it.
 */
describe('DropZone', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    function dropFiles(zone: HTMLElement, files: File[]) {
        const dataTransfer = {
            items: files.map((file) => ({ kind: 'file', getAsFile: () => file })),
            files,
        };
        return fireEvent.drop(zone, { dataTransfer });
    }

    test('a drop reaches the importer, tagged with where it happened', async () => {
        const handleImport = vi.spyOn(dataStore, 'handleImport').mockResolvedValue(undefined);
        const { container } = render(DropZone, {
            props: { surface: 'source-page', expected: 'lastfm' },
        });

        const zone = container.querySelector('.zone') as HTMLElement;
        await dropFiles(zone, [new File(['[]'], 'scrobbles.json')]);

        expect(handleImport).toHaveBeenCalledWith(expect.any(Function), {
            pick: 'drop',
            surface: 'source-page',
            expected: 'lastfm',
        });
    });

    test('the drop is stopped here, so the window handler cannot read it twice', async () => {
        vi.spyOn(dataStore, 'handleImport').mockResolvedValue(undefined);
        const { container } = render(DropZone, { props: { surface: 'source-page' } });

        const onWindowDrop = vi.fn();
        window.addEventListener('drop', onWindowDrop);

        const zone = container.querySelector('.zone') as HTMLElement;
        await dropFiles(zone, [new File(['[]'], 'scrobbles.json')]);

        window.removeEventListener('drop', onWindowDrop);
        expect(onWindowDrop).not.toHaveBeenCalled();
    });

    test('a picked file reaches the importer, though the input is reset', async () => {
        const upload = vi.spyOn(dataStore, 'handleFiles').mockResolvedValue(undefined);
        const { container } = render(DropZone, {
            props: { surface: 'source-page', expected: 'garmin' },
        });

        const file = new File(['x'], 'export.zip');
        await pickFile(container.querySelector('input[accept]') as HTMLInputElement, file);

        expect(upload).toHaveBeenCalledWith([file], {
            pick: 'file',
            surface: 'source-page',
            expected: 'garmin',
        });
    });

    test('a click anywhere on the zone opens the file picker', async () => {
        const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
        const { container } = render(DropZone, { props: { surface: 'source-page' } });

        await fireEvent.click(container.querySelector('.hint') as HTMLElement);
        expect(click).toHaveBeenCalledTimes(1);
        expect((click.mock.contexts[0] as HTMLInputElement).hasAttribute('webkitdirectory')).toBe(
            false
        );

        // The folder picker is its own, and does not open the file one as well.
        await fireEvent.click(screen.getByRole('button', { name: 'Choose a folder' }));
        expect(click).toHaveBeenCalledTimes(2);
        expect((click.mock.contexts[1] as HTMLInputElement).hasAttribute('webkitdirectory')).toBe(
            true
        );
    });

    // The input makes Chrome ask to "upload" the folder; its own picker asks to
    // view it, which is what happens.
    test('the browser’s own folder picker is used where there is one', async () => {
        const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
        const handleImport = vi.spyOn(dataStore, 'handleImport').mockResolvedValue(undefined);
        vi.stubGlobal(
            'showDirectoryPicker',
            vi.fn(async () => ({ kind: 'directory', name: 'export', async *values() {} }))
        );
        render(DropZone, { props: { surface: 'source-page', expected: 'instagram' } });

        await fireEvent.click(screen.getByRole('button', { name: 'Choose a folder' }));

        await vi.waitFor(() =>
            expect(handleImport).toHaveBeenCalledWith(expect.any(Function), {
                pick: 'folder',
                surface: 'source-page',
                expected: 'instagram',
            })
        );
        expect(click).not.toHaveBeenCalled();
    });

    test('the pickers are there for anyone who would rather not drag', () => {
        render(DropZone, { props: { surface: 'dialog' } });

        expect(screen.getByRole('button', { name: 'Choose files' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Choose a folder' })).toBeInTheDocument();
    });
});
