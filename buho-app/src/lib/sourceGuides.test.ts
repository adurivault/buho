import { describe, expect, test } from 'vitest';
import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';
import { LISTENING_SOURCES } from '#lib/visualizations/listeningGuide.ts';
import { GUIDE_SOURCES } from '#lib/visualizations/messagesGuide.ts';
import { POSITIONS_SOURCES } from '#lib/visualizations/positionsGuide.ts';
import { guidesAbout } from './sourceGuides';

const about = (id: string) => guidesAbout(CATALOG_SOURCES.find((source) => source.id === id)!);

describe('the guides about an export', () => {
    /**
     * The per-source guides are listed by their own modules, and a source added
     * without a guide would otherwise link to a 404.
     */
    test.each([
        ['listening', LISTENING_SOURCES],
        ['positions', POSITIONS_SOURCES],
        ['messages', GUIDE_SOURCES],
    ] as const)('every link into the %s guides opens one that exists', (module, guides) => {
        const linked = CATALOG_SOURCES.filter((source) =>
            guidesAbout(source).some((guide) => guide.module === module)
        );
        expect(linked.map((source) => source.id).sort()).toEqual(
            guides.map((guide) => guide.id as string).sort()
        );
    });

    test('a watch that fills three modules has a guide in each', () => {
        expect(about('garmin').map((guide) => guide.module)).toEqual([
            'positions',
            'steps',
            'health',
        ]);
    });

    /** The steps guide is about Garmin's counters, not the Health app's. */
    test('Apple Health fills steps, and no guide describes it', () => {
        expect(about('apple-health')).toEqual([]);
    });
});
