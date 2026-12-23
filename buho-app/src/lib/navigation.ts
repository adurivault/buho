/**
 * The app's two levels of navigation: the pages that work across modules, then
 * one group per module, and the pages inside each group.
 *
 * The rail lists the pages across modules one by one, then the modules, and
 * opens the module you are in to show its pages; on a phone, where the rail is
 * a bottom bar, the page header carries a group's pages as tabs (`SourceNav`).
 * Both read this file, so the two can never list different pages.
 */
import type { Path } from '$app/types';
import type { IconName } from '#lib/components/icons.ts';
import { DATA_MODULES, moduleById, type ModuleId } from '#lib/data/modules.ts';

export interface NavPage {
    label: string;
    href: Path;
    /** What the page holds, in one line: the rail's tooltip says it. */
    description: string;
    /** Its glyph: the rail has no room for the label. */
    icon: IconName;
    /**
     * Whether the page reads with nothing imported: a guide whose prose is
     * rendered on the server, with the charts joining it once there is an
     * export. Such a page is offered from the start (see `pagesOnOffer`);
     * every other page of an empty module shows the same welcome, so it waits
     * for data. A test holds this to the routes' own `ssr` flag.
     */
    readsEmpty?: true;
    /**
     * Whether the page wants the window's whole width: an Explorer, or a page
     * that is one large picture. The rail folds to its glyphs there, and opens
     * over the page on hover rather than pushing it aside (`railStore`).
     */
    wide?: true;
}

export interface NavGroup {
    id: 'across' | ModuleId;
    label: string;
    icon: IconName;
    /** Route ids starting with one of these are in the group. */
    sections: string[];
    pages: NavPage[];
    /** A module's Explorer, whose welcome takes the file while the module holds nothing. */
    explorer?: Path;
}

/** The pages that hold no data of their own and lay every module side by side. */
export const ACROSS_MODULES: NavGroup = {
    id: 'across',
    label: 'Across modules',
    icon: 'circles-overlap',
    sections: ['/calendar', '/timelapse', '/replay', '/spotify-mapped'],
    pages: [
        {
            label: 'Calendar',
            href: 'calendar',
            icon: 'calendar',
            description: 'All modules on one calendar',
        },
        {
            label: 'Timelapse',
            href: 'timelapse',
            icon: 'fast-forward',
            wide: true,
            description: 'Your whole history played day after day on one dashboard',
        },
        {
            label: 'Replay',
            href: 'replay',
            icon: 'circle-play',
            wide: true,
            description: 'Your routes by time of day, with messages, music and searches',
        },
        {
            label: 'Spotify Mapped',
            href: 'spotify-mapped',
            icon: 'folded-map',
            wide: true,
            description: 'Your plays, messages and searches on the map',
        },
    ],
};

const EXPLORE_DESCRIPTION = 'Every chart at once, each one filtering the others';

/**
 * Each module's pages, its guide first: the page the module opens on, which
 * reads before any import. Its Explorer comes second.
 */
const MODULE_PAGES: Record<ModuleId, NavPage[]> = {
    listening: [
        {
            label: 'Guide',
            href: 'listening/guide',
            icon: 'book-open',
            readsEmpty: true,
            description:
                'What a Spotify, Apple Music, Deezer or Last.fm export holds, then year by year',
        },
        {
            label: 'Explore',
            href: 'listening/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'More charts',
            href: 'listening/others',
            icon: 'chart-no-axes-column',
            description: 'Your tracks month by month, and scatter plots with the axes you pick',
        },
    ],
    watching: [
        {
            label: 'Guide',
            href: 'watching/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What a Netflix account export holds, evening by evening',
        },
        {
            label: 'Explore',
            href: 'watching/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
    ],
    positions: [
        {
            label: 'Guide',
            href: 'positions/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What a location export holds, source by source, then day by day',
        },
        {
            label: 'Explore',
            href: 'positions/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'More charts',
            href: 'positions/others',
            icon: 'chart-no-axes-column',
            description: 'Your time by country and region, and how far you went each day',
        },
    ],
    messages: [
        {
            label: 'Guide',
            href: 'messages/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What a chat export holds, service by service, then day by day',
        },
        {
            label: 'Explore',
            href: 'messages/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'More charts',
            href: 'messages/others',
            icon: 'chart-no-axes-column',
            description: 'Who writes more, who writes first and who answers faster',
        },
    ],
    activity: [
        {
            label: 'Guide',
            href: 'activity/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What Google My Activity lists, and what it leaves out',
        },
        {
            label: 'Explore',
            href: 'activity/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
    ],
    steps: [
        {
            label: 'Guide',
            href: 'steps/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'How a watch or a phone counts your steps, window by window',
        },
        {
            label: 'Explore',
            href: 'steps/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
    ],
    health: [
        {
            label: 'Guide',
            href: 'health/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What a watch, a phone or a ring writes about your heart and your nights',
        },
        {
            label: 'Explore',
            href: 'health/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
    ],
    photos: [
        {
            label: 'Guide',
            href: 'photos/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What the library knows that Photos never shows',
        },
        {
            label: 'Explore',
            href: 'photos/explore',
            icon: 'layout-dashboard',
            wide: true,
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'Faces',
            href: 'photos/faces',
            icon: 'scan-face',
            wide: true,
            description: 'Every face Photos found, run through one person at a time',
        },
        {
            label: 'Scores',
            href: 'photos/scores',
            icon: 'trophy',
            wide: true,
            description: 'How Photos scored each picture, and the ones it ranks first',
        },
    ],
};

/** A module's group, named and drawn as the module is everywhere else. */
export function moduleGroup(id: ModuleId): NavGroup {
    const module = DATA_MODULES.find((m) => m.id === id);
    if (!module) throw new Error(`Unknown module: ${id}`);
    return {
        id,
        label: module.label,
        icon: module.icon,
        sections: [module.section],
        pages: MODULE_PAGES[id],
        explorer: module.explorer,
    };
}

/**
 * The pages of a module worth linking to: every one once it holds data. Until
 * then, the ones that read without data, the guide it opens on first, and its
 * Explorer, whose welcome takes the file; the rest would only repeat that
 * welcome.
 */
export function pagesOnOffer(group: NavGroup, loaded: boolean): NavPage[] {
    if (loaded) return group.pages;
    return group.pages.filter((page) => page.readsEmpty || page.href === group.explorer);
}

/**
 * Where a module opens: its guide while it holds nothing, its Explorer once it
 * holds something.
 *
 * The guide is what explains a module to someone who has not loaded it yet,
 * and it reads before any import. Once the data is in, coming back to the
 * module is coming back to look at it, which is the Explorer's job; the guide
 * stays one step away, among the module's pages. Where the Explorer is not
 * offered (on a phone, `deviceStore.showcase`) the guide is the module.
 */
export function moduleEntry(id: ModuleId, loaded: boolean, explorerOffered = true): Path {
    const module = moduleById(id);
    return loaded && explorerOffered ? module.explorer : module.href;
}

/** The page of the rail at the route `routeId`, and the group it is in. */
function pageAt(routeId: string | null | undefined): { group: NavGroup; page: NavPage } | null {
    if (!routeId) return null;
    for (const group of [ACROSS_MODULES, ...DATA_MODULES.map((m) => moduleGroup(m.id))]) {
        const page = group.pages.find(
            (page) => routeId === `/${page.href}` || routeId.startsWith(`/${page.href}/`)
        );
        if (page) return { group, page };
    }
    return null;
}

/**
 * Whether the route `routeId` is a page that wants the window's whole width
 * (`NavPage.wide`). Every other page, the home and the guides among them, is
 * read rather than pointed at, and has room beside it for the rail's words.
 */
export function pageIsWide(routeId: string | null | undefined): boolean {
    return pageAt(routeId)?.page.wide === true;
}

/**
 * What the browser tab says on a page of the rail: the module, then the page.
 *
 * Every page needs a title, because Svelte sets `document.title` and never
 * puts it back: a page without one keeps the last page's, a guide's included.
 * The guides set theirs themselves, written for search results along with the
 * rest of their head (`Seo`), and so do the routes outside the rail: for those
 * this is null.
 */
export function tabTitle(routeId: string | null | undefined): string | null {
    const here = pageAt(routeId);
    if (!here || here.page.readsEmpty) return null;
    return here.group.id === 'across'
        ? `${here.page.label} — Buho`
        : `${here.group.label} · ${here.page.label} — Buho`;
}

/** Whether the route `routeId` (SvelteKit's `page.route.id`) is in `group`. */
export function inGroup(group: NavGroup, routeId: string | null | undefined): boolean {
    if (!routeId) return false;
    return group.sections.some(
        (section) => routeId === section || routeId.startsWith(`${section}/`)
    );
}
