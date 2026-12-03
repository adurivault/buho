import { describe, expect, it } from 'vitest';
import { LocalFilterStore } from './localFilters.svelte';

describe('LocalFilterStore', () => {
    it('sets and removes filters, and keeps them to itself', () => {
        const a = new LocalFilterStore();
        const b = new LocalFilterStore();
        a.setFilter('country', 'France');
        a.setFilter('region', 'Bretagne');
        expect(a.activeFilters).toEqual({ country: 'France', region: 'Bretagne' });
        expect(b.activeFilters).toEqual({});
        a.removeFilter('region');
        a.removeFilter('department');
        expect(a.activeFilters).toEqual({ country: 'France' });
    });
});
