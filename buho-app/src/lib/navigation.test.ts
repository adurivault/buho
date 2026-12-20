import { describe, expect, test } from 'vitest';
import { DATA_MODULES } from '#lib/data/modules.ts';
import {
    ACROSS_MODULES,
    inGroup,
    moduleEntry,
    moduleGroup,
    pageIsWide,
    pagesOnOffer,
    tabTitle,
} from './navigation';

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

/** Every route's page and the components beside it, as source, by file. */
const routeSources = import.meta.glob<string>('/src/routes/**/*.svelte', {
    query: '?raw',
    import: 'default',
    eager: true,
});

/** The pages whose load sends every visit on to another address: they never show. */
const redirected = Object.entries(
    import.meta.glob<string>('/src/routes/**/+page.ts', {
        query: '?raw',
        import: 'default',
        eager: true,
    })
)
    .filter(([, source]) => /\bredirect\(/.test(source))
    .map(([file]) => file.replace(/\+page\.ts$/, '+page.svelte'));

describe('navigation', () => {
    test('a module opens on its guide, its Explorer second', () => {
        for (const module of DATA_MODULES) {
            const pages = moduleGroup(module.id).pages;
            expect(pages[0].href).toBe(module.href);
            expect(pages[0].readsEmpty, module.id).toBe(true);
            expect(pages[1].href).toBe(module.explorer);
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
        const guides = [
            'listening/guide',
            'positions/guide',
            'messages/guide',
            'activity/guide',
            'steps/guide',
            'health/guide',
            'photos/guide',
        ];
        for (const href of guides) expect(ssrByHref[href]).toBe(true);
        for (const module of DATA_MODULES) {
            for (const page of moduleGroup(module.id).pages) {
                expect(page.readsEmpty === true, page.href).toBe(ssrByHref[page.href] === true);
            }
        }
    });

    test('a module holding nothing offers its guide, and its Explorer for the welcome', () => {
        const hrefs = (id: Parameters<typeof moduleGroup>[0], loaded: boolean) =>
            pagesOnOffer(moduleGroup(id), loaded).map((page) => page.href);

        expect(hrefs('listening', false)).toEqual(['listening/guide', 'listening/explore']);
        expect(hrefs('photos', false)).toEqual(['photos/guide', 'photos/explore']);
        expect(hrefs('messages', false)).toEqual(['messages/guide', 'messages/explore']);
        expect(hrefs('steps', false)).toEqual(['steps/guide', 'steps/explore']);
        expect(hrefs('listening', true)).toEqual([
            'listening/guide',
            'listening/explore',
            'listening/others',
        ]);
        expect(hrefs('photos', true)).toEqual([
            'photos/guide',
            'photos/explore',
            'photos/faces',
            'photos/scores',
        ]);
    });

    test('a module opens on its guide while empty, on its Explorer once it holds data', () => {
        for (const module of DATA_MODULES) {
            expect(moduleEntry(module.id, false)).toBe(module.href);
            expect(moduleEntry(module.id, true)).toBe(module.explorer);
            // On a phone the Explorer is not offered: the guide is the module.
            expect(moduleEntry(module.id, true, false)).toBe(module.href);
        }
    });

    test('the Explorers and the pages that are one large picture are wide; the rest are read', () => {
        for (const module of DATA_MODULES) {
            expect(pageIsWide(`/${module.explorer}`), module.id).toBe(true);
            expect(pageIsWide(`/${module.href}`), module.id).toBe(false);
        }
        expect(pageIsWide('/listening/guide/[source]')).toBe(false);
        expect(pageIsWide('/listening/others')).toBe(false);
        expect(pageIsWide('/photos/faces')).toBe(true);
        expect(pageIsWide('/replay')).toBe(true);
        expect(pageIsWide('/spotify-mapped')).toBe(true);
        expect(pageIsWide('/calendar')).toBe(false);
        expect(pageIsWide('/')).toBe(false);
        expect(pageIsWide('/faq')).toBe(false);
        expect(pageIsWide(null)).toBe(false);
    });

    test('a page of the rail names its tab after its module and its label', () => {
        expect(tabTitle('/listening/explore')).toBe('Listening · Explore — Buho');
        expect(tabTitle('/activity/explore')).toBe('Google activity · Explore — Buho');
        expect(tabTitle('/positions/others')).toBe('Positions · Others — Buho');
        expect(tabTitle('/photos/faces')).toBe('Photos · Faces — Buho');
        expect(tabTitle('/calendar')).toBe('Calendar — Buho');
        expect(tabTitle('/spotify-mapped')).toBe('Spotify Mapped — Buho');
    });

    test('a guide, and a page outside the rail, keep the title they set themselves', () => {
        expect(tabTitle('/listening/guide')).toBeNull();
        expect(tabTitle('/listening/guide/[source]')).toBeNull();
        expect(tabTitle('/steps/guide')).toBeNull();
        expect(tabTitle('/')).toBeNull();
        expect(tabTitle('/faq')).toBeNull();
        expect(tabTitle('/sources/[source]')).toBeNull();
        expect(tabTitle('/listeningparty')).toBeNull();
        expect(tabTitle(null)).toBeNull();
    });

    test('every page names its tab: from the rail, or in a head of its own', () => {
        // Svelte never puts `document.title` back, so a page with neither keeps
        // the title of whichever page came before it.
        const pages = Object.keys(routeSources).filter((file) => file.endsWith('/+page.svelte'));
        expect(pages.length).toBeGreaterThan(20);
        for (const file of pages) {
            if (redirected.includes(file)) continue;
            const routeId =
                file.replace(/^\/src\/routes/, '').replace(/\/\+page\.svelte$/, '') || '/';
            if (tabTitle(routeId)) continue;
            // `Seo` in the page, or in a component of its own folder that it renders.
            const folder = file.slice(0, file.length - '+page.svelte'.length);
            const own = Object.entries(routeSources).filter(([other]) => {
                const name = other.slice(folder.length);
                return (
                    other === file ||
                    (other.startsWith(folder) &&
                        !name.includes('/') &&
                        routeSources[file].includes(`'./${name}'`))
                );
            });
            expect(
                own.some(([, source]) => source.includes('<Seo')),
                routeId
            ).toBe(true);
        }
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
