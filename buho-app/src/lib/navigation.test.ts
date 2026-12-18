import { describe, expect, test } from 'vitest';
import { DATA_MODULES } from '#lib/data/modules.ts';
import { ACROSS_MODULES, inGroup, moduleGroup, pagesOnOffer } from './navigation';

/**
 * Each module page's `ssr` flag, by href (`listening/guide`). A page rendered on
 * the server is one whose content is in the HTML before any import; the rest
 * inherit `ssr = false` from the root layout and are empty shells until then.
 */
const ssrByHref = Object.fromEntries(
    Object.entries(
        import.meta.glob<boolean>('/src/routes/*/*/+page.ts', { import: 'ssr', eager: true })
    ).map(([file, ssr]) => [file.replace(/^\/src\/routes\//, '').replace(/\/\+page\.ts$/, ''), ssr])
);

describe('navigation', () => {
    test('a module opens on the page its sidebar entry has always pointed at', () => {
        for (const module of DATA_MODULES) {
            expect(moduleGroup(module.id).pages[0].href).toBe(module.href);
        }
    });

    test('a module that has a guide lists it among its pages', () => {
        for (const module of DATA_MODULES) {
            if (!module.guide) continue;
            expect(moduleGroup(module.id).pages.map((page) => page.href)).toContain(module.guide);
        }
    });

    test('a page reads with nothing imported exactly when it is rendered on the server', () => {
        // Offering a page before any import is only honest if it has something
        // to say then, and a guide that gains a server render should be offered.
        const guides = ['listening/guide', 'positions/guide', 'messages/guide', 'photos/guide'];
        for (const href of guides) expect(ssrByHref[href]).toBe(true);
        for (const module of DATA_MODULES) {
            for (const page of moduleGroup(module.id).pages) {
                expect(page.readsEmpty === true, page.href).toBe(ssrByHref[page.href] === true);
            }
        }
    });

    test('a module holding nothing offers its welcome and the pages that read without data', () => {
        const hrefs = (id: Parameters<typeof moduleGroup>[0], loaded: boolean) =>
            pagesOnOffer(moduleGroup(id), loaded).map((page) => page.href);

        expect(hrefs('listening', false)).toEqual(['listening/explore', 'listening/guide']);
        expect(hrefs('photos', false)).toEqual(['photos/explore', 'photos/guide']);
        expect(hrefs('messages', false)).toEqual(['messages/explore', 'messages/guide']);
        expect(hrefs('steps', false)).toEqual(['steps/explore']);
        expect(hrefs('listening', true)).toEqual([
            'listening/explore',
            'listening/guide',
            'listening/others',
        ]);
    });

    test('every page says what it is, for the tooltip', () => {
        for (const group of [ACROSS_MODULES, ...DATA_MODULES.map((m) => moduleGroup(m.id))]) {
            for (const page of group.pages) expect(page.description.length).toBeGreaterThan(0);
        }
    });

    test('the calendar, the replay and Spotify Mapped sit together, across modules', () => {
        expect(ACROSS_MODULES.pages.map((page) => page.label)).toEqual([
            'Calendar',
            'Replay',
            'Spotify Mapped',
        ]);
        expect(inGroup(ACROSS_MODULES, '/calendar')).toBe(true);
        expect(inGroup(ACROSS_MODULES, '/replay')).toBe(true);
        expect(inGroup(ACROSS_MODULES, '/spotify-mapped')).toBe(true);
        expect(inGroup(ACROSS_MODULES, '/listening/guide')).toBe(false);
    });

    test('a route belongs to its section, not to one that merely shares a prefix', () => {
        const listening = moduleGroup('listening');
        expect(inGroup(listening, '/listening/guide')).toBe(true);
        expect(inGroup(listening, '/listening')).toBe(true);
        expect(inGroup(listening, '/listeningparty')).toBe(false);
        expect(inGroup(listening, null)).toBe(false);
    });
});
