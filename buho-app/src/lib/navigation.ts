/**
 * The app's two levels of navigation: the groups the rail lists — the pages
 * that work across modules, then one group per module — and the pages inside
 * each group.
 *
 * The rail opens the group you are in to show its pages; on a phone, where the
 * rail is a bottom bar, the page header carries them as tabs (`SourceNav`).
 * Both read this file, so the two can never list different pages.
 */
import type { Path } from '$app/types';
import type { IconName } from '#lib/components/icons.ts';
import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';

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
}

export interface NavGroup {
    id: 'across' | ModuleId;
    label: string;
    icon: IconName;
    /** Route ids starting with one of these are in the group. */
    sections: string[];
    pages: NavPage[];
}

/** The pages that hold no data of their own and lay every module side by side. */
export const ACROSS_MODULES: NavGroup = {
    id: 'across',
    label: 'Across modules',
    icon: 'circles-overlap',
    sections: ['/calendar', '/replay', '/spotify-mapped'],
    pages: [
        {
            label: 'Calendar',
            href: 'calendar',
            icon: 'calendar',
            description: 'All modules on one calendar',
        },
        {
            label: 'Replay',
            href: 'replay',
            icon: 'circle-play',
            description: 'Your routes by time of day, with messages, music and searches',
        },
        {
            label: 'Spotify Mapped',
            href: 'spotify-mapped',
            icon: 'folded-map',
            description: 'Your plays, messages and searches on the map',
        },
    ],
};

const EXPLORE_DESCRIPTION = 'Every chart at once, each one filtering the others';

/** Each module's pages, its Explorer first: the page the module opens on. */
const MODULE_PAGES: Record<ModuleId, NavPage[]> = {
    listening: [
        {
            label: 'Explore',
            href: 'listening/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'Guide',
            href: 'listening/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'Your listening, told section by section',
        },
        {
            label: 'Others',
            href: 'listening/others',
            icon: 'chart-no-axes-column',
            description: "The charts that didn't earn a place in the guide",
        },
    ],
    positions: [
        {
            label: 'Explore',
            href: 'positions/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'Guide',
            href: 'positions/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What a Timeline export holds, point by point, then day by day',
        },
        {
            label: 'Others',
            href: 'positions/others',
            icon: 'chart-no-axes-column',
            description: "The maps and charts that didn't earn a place in the guide",
        },
    ],
    messages: [
        {
            label: 'Explore',
            href: 'messages/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'Guide',
            href: 'messages/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What a WhatsApp chat export holds, line by line, then day by day',
        },
        {
            label: 'Others',
            href: 'messages/others',
            icon: 'chart-no-axes-column',
            description: 'More charts of who you wrote to, and when',
        },
    ],
    activity: [
        {
            label: 'Explore',
            href: 'activity/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
    ],
    steps: [
        {
            label: 'Explore',
            href: 'steps/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
    ],
    health: [
        {
            label: 'Explore',
            href: 'health/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
    ],
    photos: [
        {
            label: 'Explore',
            href: 'photos/explore',
            icon: 'layout-dashboard',
            description: EXPLORE_DESCRIPTION,
        },
        {
            label: 'Faces',
            href: 'photos/faces',
            icon: 'scan-face',
            description: 'Every face Photos found, run through one person at a time',
        },
        {
            label: 'Scores',
            href: 'photos/scores',
            icon: 'trophy',
            description: 'How Photos scored each picture, and the ones it ranks first',
        },
        {
            label: 'Guide',
            href: 'photos/guide',
            icon: 'book-open',
            readsEmpty: true,
            description: 'What the library knows that Photos never shows',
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
    };
}

/**
 * The pages of a module worth linking to: every one once it holds data. Until
 * then, the page it opens on, whose welcome takes the file, and the ones that
 * read without data; the rest would only repeat that welcome.
 */
export function pagesOnOffer(group: NavGroup, loaded: boolean): NavPage[] {
    if (loaded) return group.pages;
    return group.pages.filter((page, index) => index === 0 || page.readsEmpty);
}

/** Whether the route `routeId` (SvelteKit's `page.route.id`) is in `group`. */
export function inGroup(group: NavGroup, routeId: string | null | undefined): boolean {
    if (!routeId) return false;
    return group.sections.some(
        (section) => routeId === section || routeId.startsWith(`${section}/`)
    );
}
