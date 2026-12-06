import { describe, expect, test } from 'vitest';
import { DATA_MODULES } from '#lib/data/modules.ts';
import { ACROSS_MODULES, inGroup, moduleGroup } from './navigation';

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
