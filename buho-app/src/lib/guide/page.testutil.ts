import { afterEach, vi } from 'vitest';
import type { ModuleId } from '#lib/data/modules.ts';
import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';

/**
 * What the tests of the guide pages share. They mock the module's queries and
 * the charts jsdom cannot draw; the store is the real one, told what is loaded.
 */

/** Says that `module` holds rows from these sources, by catalog id. */
export function loadRows(
    module: ModuleId,
    rows: Record<string, number>,
    { sample = false } = {}
): void {
    dataStore.sources = CATALOG_SOURCES.filter(({ id }) => id in rows).map(
        ({ id, label, icon }) => ({
            id,
            label,
            icon,
            holdings: [{ module, rows: rows[id] }],
            rows: rows[id],
        })
    );
    dataStore.demoModules[module] = sample;
    dataStore.loaded[module] = true;
}

/** Sets a page test up: nothing is loaded between tests, and no call counted. */
export function useGuidePage(): void {
    // jsdom lays nothing out, so it has no scrolling to do.
    Element.prototype.scrollIntoView = () => {};
    afterEach(() => {
        dataStore.reset();
        vi.clearAllMocks();
    });
}

/** Text with its spaces folded: a locale may group digits with a narrow one. */
export const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The prose of a step, all its paragraphs as one line. */
export const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

/** The sentence that says what is read, over which days. */
export const coverage = () => fold(document.querySelector('.period .live')?.textContent);

/** The figures set in the sentences: those read, or the places held for them. */
export const figures = () => document.querySelectorAll('.guide-value:not(.placeholder)');
export const placeholders = () => document.querySelectorAll('.guide-value.placeholder');
