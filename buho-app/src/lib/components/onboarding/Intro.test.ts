import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goto } from '$app/navigation';
import Intro from './Intro.svelte';
import { loadDemo } from '#lib/demo/load.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}) }));

// The sample itself is the demo's business: here it only has to arrive, or not.
vi.mock('#lib/demo/load.ts', () => ({ loadDemo: vi.fn() }));

const EXPLORER = expect.stringMatching(/\/listening\/explore$/);

function open() {
    const onBrowse = vi.fn();
    const onQuickStart = vi.fn();
    const view = render(Intro, { props: { onBrowse, onQuickStart } });
    return { ...view, onBrowse, onQuickStart };
}

const tryDemo = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Try it with demo data' }));

beforeEach(() => {
    dataStore.reset();
    vi.mocked(loadDemo).mockImplementation(async (module) => {
        dataStore.loaded[module] = true;
    });
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

describe('the door', () => {
    it('builds the sample on a click, never on sight, and opens the Explorer on it', async () => {
        open();
        expect(loadDemo).not.toHaveBeenCalled();

        await tryDemo();

        await waitFor(() => expect(goto).toHaveBeenCalledWith(EXPLORER));
        expect(loadDemo).toHaveBeenCalledExactlyOnceWith('listening');
    });

    it('goes back to a sample already there without building it again', async () => {
        dataStore.loaded.listening = true;
        open();

        await tryDemo();

        await waitFor(() => expect(goto).toHaveBeenCalledWith(EXPLORER));
        expect(loadDemo).not.toHaveBeenCalled();
    });

    it('stays put when the sample could not be built', async () => {
        vi.mocked(loadDemo).mockResolvedValue(undefined);
        open();

        await tryDemo();

        await waitFor(() => expect(loadDemo).toHaveBeenCalled());
        await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Try it with demo data' })).toBeEnabled()
        );
        expect(goto).not.toHaveBeenCalled();
    });

    it('leaves alone a visitor who went elsewhere while it was building', async () => {
        let finish = () => {};
        vi.mocked(loadDemo).mockImplementation(async (module) => {
            await new Promise<void>((resolve) => (finish = resolve));
            dataStore.loaded[module] = true;
        });
        const { unmount } = open();

        await tryDemo();
        await waitFor(() => expect(loadDemo).toHaveBeenCalled());
        expect(screen.getByRole('button', { name: 'Building the sample…' })).toBeDisabled();
        unmount();
        finish();
        await vi.waitFor(() => expect(dataStore.loaded.listening).toBe(true));
        await Promise.resolve();

        expect(goto).not.toHaveBeenCalled();
    });

    it('says what an export is before asking for one', () => {
        const { container } = open();
        const text = container.textContent ?? '';

        const meaning = text.indexOf('the copy of your data a service gives you');
        expect(meaning).toBeGreaterThan(-1);
        expect(meaning).toBeLessThan(text.indexOf('Drop your export here'));
    });

    it('leads to every service, and straight to WhatsApp', async () => {
        const { onBrowse, onQuickStart } = open();

        await fireEvent.click(screen.getByRole('button', { name: 'Pick a service' }));
        expect(onBrowse).toHaveBeenCalledOnce();
        expect(onQuickStart).not.toHaveBeenCalled();

        await fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
        expect(onQuickStart).toHaveBeenCalledOnce();
    });
});
