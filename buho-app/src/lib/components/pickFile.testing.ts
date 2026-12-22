import { fireEvent } from '@testing-library/svelte';

/**
 * Picks a file the way a browser does: the input's list is one live object, and resetting the
 * input empties it. jsdom hands out a new list instead, which hides a handler reading it too late.
 */
export function pickFile(input: HTMLInputElement, file: File) {
    const files = [file];
    Object.defineProperty(input, 'files', { configurable: true, get: () => files });
    Object.defineProperty(input, 'value', {
        configurable: true,
        get: () => '',
        set: () => files.splice(0),
    });
    return fireEvent.change(input);
}
