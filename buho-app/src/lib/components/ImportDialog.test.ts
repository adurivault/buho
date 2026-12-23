import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import ImportDialog from './ImportDialog.svelte';
import { pickFile } from './pickFile.testing.ts';
import { tick } from 'svelte';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { modals } from '#lib/stores/modals.svelte.ts';
import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';
import * as owner from '#lib/data/queries/owner.ts';
import type { LoadedSource } from '#lib/data/queries/inventory.ts';
import type { ModuleId } from '#lib/data/modules.ts';

function open(focus?: ModuleId) {
    const onClose = vi.fn();
    render(ImportDialog, { props: { open: true, onClose, focus } });
    return { onClose };
}

const source = (over: Partial<LoadedSource> & Pick<LoadedSource, 'id'>): LoadedSource => ({
    label: over.id,
    icon: 'spotify',
    holdings: [{ module: 'listening', rows: 12 }],
    rows: 12,
    ...over,
});

// The dialog is portalled into <body>, so it outlives the render container.
afterEach(cleanup);

describe('ImportDialog', () => {
    beforeEach(() => {
        dataStore.reset();
    });

    it('says the whole page is the drop zone, and still offers both pickers', () => {
        open();
        expect(screen.getByText(/anywhere on the page/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Choose files' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Choose a folder' })).toBeInTheDocument();
    });

    it('accepts every format Buho reads, from any page', () => {
        // One dialog for all five modules: narrowing `accept` per page is exactly
        // the cloisoning this replaced.
        const { container } = render(ImportDialog, {
            props: { open: true, onClose: vi.fn() },
        });
        const inputs = container.querySelectorAll('input[type="file"]');

        expect(inputs).toHaveLength(2);
        expect((inputs[0] as HTMLInputElement).accept).toBe(
            '.json,.txt,.xml,.zip,.xlsx,.fit,.db,.db-wal,.buho'
        );
        expect((inputs[0] as HTMLInputElement).multiple).toBe(true);
        // Folder picking needs its own control: `webkitdirectory` turns the
        // native chooser into a directory-only one.
        expect(inputs[1].hasAttribute('webkitdirectory')).toBe(true);
    });

    it('keeps the export instructions collapsed until asked for', async () => {
        open();
        expect(screen.queryByRole('tablist')).toBeNull();

        await fireEvent.click(screen.getByText(/how do I get one/i));
        expect(screen.getByRole('tablist')).toBeInTheDocument();
    });

    it('offers a guide for every source in the catalog', async () => {
        open();
        await fireEvent.click(screen.getByText(/how do I get one/i));

        const tabs = screen.getAllByRole('tab');
        expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(
            CATALOG_SOURCES.map((source) => source.label)
        );
    });

    it('preselects the guide for the page it was opened from', async () => {
        open('messages');
        await fireEvent.click(screen.getByText(/how do I get one/i));

        expect(screen.getByRole('tab', { name: 'Messenger' })).toHaveAttribute(
            'aria-selected',
            'true'
        );
        expect(screen.getByRole('link', { name: 'Open Messenger' })).toBeInTheDocument();
    });

    it('switches to another service without leaving the dialog', async () => {
        open('listening');
        await fireEvent.click(screen.getByText(/how do I get one/i));
        await fireEvent.click(screen.getByRole('tab', { name: 'Deezer' }));

        expect(screen.getByRole('link', { name: 'Open Deezer' })).toHaveAttribute(
            'href',
            'https://www.deezer.com/account/personal_data'
        );
    });

    it('splits the Timeline steps by phone', async () => {
        open('positions');
        await fireEvent.click(screen.getByText(/how do I get one/i));

        expect(screen.getByText(/\(not Google Maps\)/)).toBeInTheDocument();

        await fireEvent.click(screen.getByRole('tab', { name: 'iPhone' }));
        expect(screen.queryByText(/\(not Google Maps\)/)).toBeNull();
        expect(screen.getByText(/Location & privacy settings/i)).toBeInTheDocument();
    });

    it('lists what is loaded, with a way to take it back out', async () => {
        dataStore.sources = [
            source({ id: 'spotify', label: 'Spotify' }),
            source({
                id: 'garmin',
                label: 'Garmin Connect',
                icon: 'garmin',
                holdings: [
                    { module: 'positions', rows: 400 },
                    { module: 'steps', rows: 12 },
                ],
            }),
        ];
        open();

        expect(screen.getByText("What's loaded")).toBeInTheDocument();
        // A Garmin export feeds two modules, and the list has to say so.
        expect(screen.getByText(/Positions · .+ — Steps · /)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Remove Garmin Connect' })).toBeInTheDocument();
    });

    it('asks twice before removing, since nothing here is persisted', async () => {
        const remove = vi.spyOn(dataStore, 'removeSource').mockImplementation(async () => {});
        dataStore.sources = [source({ id: 'deezer', label: 'Deezer' })];
        open();

        await fireEvent.click(screen.getByRole('button', { name: 'Remove Deezer' }));
        expect(remove).not.toHaveBeenCalled();

        await fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
        expect(remove).toHaveBeenCalledWith('deezer');
    });

    it('says demo data goes on its own, and lists nothing to remove', () => {
        // The store keeps demo plays out of the inventory (they are not
        // something you imported), so there is nothing here to take back out —
        // just the warning that they're about to be cleared.
        dataStore.loaded.listening = true;
        dataStore.demoModules.listening = true;
        open();

        expect(screen.getByText(/looking at demo data/i)).toBeInTheDocument();
        expect(screen.queryByText("What's loaded")).toBeNull();
    });

    /**
     * While it is up, the dialog owns drops: the window-wide overlay stands
     * down, so the dialog is not a dead rectangle over the page someone just
     * aimed a file at.
     */
    it('holds the window overlay back for as long as it is open', async () => {
        const { onClose } = open();
        await tick();
        expect(modals.open).toBe(true);

        await fireEvent.keyDown(window, { key: 'Escape' });
        await tick();
        expect(onClose).toHaveBeenCalled();
        expect(modals.open).toBe(false);
    });

    it('takes a drop itself, and only once', async () => {
        const handle = vi.spyOn(dataStore, 'handleImport').mockImplementation(async () => {});
        dataStore.sources = [source({ id: 'spotify', label: 'Spotify' })];
        open();

        // Stands in for the window-wide overlay: if the event reaches here, the
        // same files get imported a second time.
        const reachedWindow = vi.fn();
        window.addEventListener('drop', reachedWindow);

        const zone = screen.getByText('Drop your export here').parentElement!;
        const drop = new Event('drop', { bubbles: true, cancelable: true });
        Object.defineProperty(drop, 'dataTransfer', {
            value: { types: ['Files'], items: [], files: [] },
        });
        zone.dispatchEvent(drop);
        await tick();

        expect(handle).toHaveBeenCalledTimes(1);
        expect(reachedWindow).not.toHaveBeenCalled();

        window.removeEventListener('drop', reachedWindow);
    });

    it('hands a picked file to the importer, though the input is reset', async () => {
        const upload = vi.spyOn(dataStore, 'handleFiles').mockResolvedValue(undefined);
        const { container } = render(ImportDialog, {
            props: { open: true, onClose: vi.fn() },
        });

        const file = new File(['x'], 'export.zip');
        await pickFile(container.querySelector('input[accept]') as HTMLInputElement, file);

        expect(upload).toHaveBeenCalledWith([file], { pick: 'file', surface: 'dialog' });
        upload.mockRestore();
    });

    it('closes on Escape', async () => {
        const { onClose } = open();
        await fireEvent.keyDown(window, { key: 'Escape' });

        expect(onClose).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    describe('who you are, on the services that do not say', () => {
        const whatsapp = source({
            id: 'whatsapp',
            label: 'WhatsApp',
            network: 'whatsapp',
            holdings: [{ module: 'messages', rows: 5 }],
            owners: ['Alice'],
        });

        it('shows the name it settled on, and takes another', async () => {
            vi.spyOn(owner, 'getCorrespondents').mockResolvedValue([
                { name: 'Alice', threads: 1, messages: 3 },
                { name: 'Me', threads: 1, messages: 2 },
            ]);
            const setOwner = vi.spyOn(dataStore, 'setOwner').mockResolvedValue();
            dataStore.sources = [whatsapp];
            open();
            expect(screen.getByText('Alice')).toBeInTheDocument();

            await fireEvent.click(screen.getByRole('button', { name: 'Change' }));
            await fireEvent.click(await screen.findByRole('checkbox', { name: /^Me/ }));
            await fireEvent.click(screen.getByRole('checkbox', { name: /^Alice/ }));
            await fireEvent.click(screen.getByRole('button', { name: "That's me" }));

            expect(setOwner).toHaveBeenCalledWith('whatsapp', ['Me']);
        });

        it('has nothing to ask about an export that names its owner', () => {
            dataStore.sources = [
                { ...whatsapp, id: 'telegram', network: 'telegram', owners: undefined },
            ];
            open();
            expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
        });
    });
});
