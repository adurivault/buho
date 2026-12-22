import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExplorerFiltersStore } from './explorerFilters.svelte';

/**
 * The Explorer's filter events are the app's most detailed telemetry, so they
 * are also where a leak of the user's own data would be easiest. These tests
 * pin what leaves the browser: dimension keys, origins and counts — never a
 * selected value.
 */
describe('explorer filter analytics', () => {
    let track: ReturnType<typeof vi.fn>;
    let filters: ExplorerFiltersStore;

    const payloads = (name: string) =>
        track.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

    beforeEach(() => {
        track = vi.fn();
        (window as unknown as { umami?: unknown }).umami = { track };
        window.history.replaceState({}, '', '/listening/explore');
        filters = new ExplorerFiltersStore();
    });

    afterEach(() => {
        delete (window as unknown as { umami?: unknown }).umami;
    });

    it('reports the dimension and the view it came from', () => {
        filters.setFilter('artist_name', 'Daft Punk', 'treemap');

        expect(payloads('filter-set')[0]).toMatchObject({
            page: 'listening',
            mode: 'explore',
            dimension: 'artist_name',
            origin: 'treemap',
            dimOrigin: 'artist_name@treemap',
        });
    });

    it('never sends the selected value', () => {
        filters.setFilter('artist_name', 'Daft Punk', 'pie');
        filters.setFilter('cadence', { min: 2023, max: 2024 }, 'bar');

        const serialized = JSON.stringify(track.mock.calls);
        expect(serialized).not.toContain('Daft Punk');
        expect(serialized).not.toContain('2023');
    });

    it('reports which dimensions are used together', () => {
        filters.setFilter('hour_of_day', '20', 'pie');
        filters.setFilter('device', 'phone', 'pie');

        const combos = payloads('filter-combo').map((p) => (p as { combo: string }).combo);
        expect(combos).toContain('device+hour_of_day');
    });

    it('reports the combination that was cleared, and only when there was one', () => {
        filters.clearAll();
        expect(payloads('filter-clear')).toHaveLength(0);

        filters.setFilter('platform', 'web', 'pie');
        filters.clearAll('unknown');

        expect(payloads('filter-clear')[0]).toMatchObject({ combo: 'platform', dimensions: '1' });
    });

    it('stays silent when removing a filter that is not applied', () => {
        filters.removeFilter('skipped', 'pie');
        expect(payloads('filter-remove')).toHaveLength(0);
    });
});

describe('explorer filters', () => {
    let filters: ExplorerFiltersStore;

    beforeEach(() => {
        filters = new ExplorerFiltersStore();
    });

    it('starts empty', () => {
        expect(filters.activeFilters).toEqual({});
        expect(filters.hasActiveFilters).toBe(false);
    });

    it('sets, removes and clears them', () => {
        filters.setFilter('artist_name', 'Daft Punk');
        filters.setFilter('cadence', { min: 100, max: null });
        expect(filters.hasActiveFilters).toBe(true);
        expect(filters.activeFilters).toEqual({
            artist_name: 'Daft Punk',
            cadence: { min: 100, max: null },
        });

        filters.removeFilter('artist_name');
        expect(filters.activeFilters).toEqual({ cadence: { min: 100, max: null } });

        filters.clearAll();
        expect(filters.activeFilters).toEqual({});
        expect(filters.hasActiveFilters).toBe(false);
    });
});
