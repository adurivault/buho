import { describe, expect, it } from 'vitest';
import { DATA_MODULES } from '#lib/data/modules.ts';
import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';
import { guideHref, guidesAbout, guidesOf, mainGuide } from './guides';

const about = (id: string) => guidesAbout(CATALOG_SOURCES.find((source) => source.id === id)!);

describe('mainGuide', () => {
    it('opens on the first guide before anything is loaded', () => {
        expect(mainGuide('messages', [])).toBe('whatsapp');
    });

    it('opens on the source with the most rows, ignoring sources without a guide', () => {
        const count = (source: string, rows: number) => ({ source, label: source, rows });
        expect(
            mainGuide('listening', [
                count('spotify', 10),
                count('lastfm', 400),
                count('elsewhere', 9_000),
            ])
        ).toBe('lastfm');
    });
});

describe('the guides about an export', () => {
    it('is about an export that fills the module, in every module', () => {
        for (const { id: module } of DATA_MODULES) {
            for (const { id } of guidesOf(module)) {
                expect(
                    about(id).map((guide) => guide.module),
                    `${module}/${id}`
                ).toContain(module);
            }
        }
    });

    it('has one address per source where a module has several, a single one elsewhere', () => {
        expect(guideHref('positions', 'arc')).toBe('/positions/guide/arc');
        expect(guideHref('steps', 'garmin')).toBe('/steps/guide/garmin');
        expect(guideHref('health', 'oura')).toBe('/health/guide/oura');
        expect(guideHref('photos', 'apple-photos')).toBe('/photos/guide');
        expect(guideHref('positions', 'spotify')).toBeNull();
    });

    it('finds a guide in each of the three modules a watch fills', () => {
        expect(about('garmin').map((guide) => guide.module)).toEqual([
            'positions',
            'steps',
            'health',
        ]);
    });

    it('covers every export, in each module it fills', () => {
        for (const source of CATALOG_SOURCES) {
            expect(
                guidesAbout(source).map(({ module }) => module),
                source.id
            ).toHaveLength(source.fills.length);
        }
    });
});
