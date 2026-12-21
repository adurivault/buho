import { resolve } from '$app/paths';
import { modulesFilledBy, type CatalogSource } from '#lib/data/sources/catalog.ts';
import type { ModuleId } from '#lib/data/modules.ts';

/**
 * From an export to the guides that describe it: the way out of a source's page
 * for whoever wants to know what is in the file before asking for it. The way
 * back is on every guide (`GuideHero`).
 *
 * A module filled by a source is not enough to have a guide about it. Listening,
 * positions and messages have one per source; the others have a single guide,
 * written about one export, and Apple Health's steps are in none.
 */

/** A guide about an export. */
export interface SourceGuideLink {
    module: ModuleId;
    /** The part of the export it covers, for an export with several guides. */
    topic: string;
    href: string;
}

const GUIDES: Record<ModuleId, { topic: string; href: (source: string) => string | null }> = {
    listening: {
        topic: 'plays',
        href: (source) => resolve('/listening/guide/[source]', { source }),
    },
    positions: {
        topic: 'GPS tracks',
        href: (source) => resolve('/positions/guide/[source]', { source }),
    },
    messages: {
        topic: 'messages',
        href: (source) => resolve('/messages/guide/[source]', { source }),
    },
    activity: {
        topic: 'activity',
        href: (source) => (source === 'google-activity' ? resolve('/activity/guide') : null),
    },
    steps: {
        topic: 'step counts',
        href: (source) => (source === 'garmin' ? resolve('/steps/guide') : null),
    },
    health: {
        topic: 'heart rate and stress',
        href: (source) => (source === 'garmin' ? resolve('/health/guide') : null),
    },
    photos: {
        topic: 'photos',
        href: (source) => (source === 'apple-photos' ? resolve('/photos/guide') : null),
    },
};

/** The guides about this export, in sidebar order. Empty when none is. */
export function guidesAbout(source: CatalogSource): SourceGuideLink[] {
    return modulesFilledBy(source).flatMap(({ id }) => {
        const { topic, href } = GUIDES[id];
        const link = href(source.id);
        return link ? [{ module: id, topic, href: link }] : [];
    });
}
