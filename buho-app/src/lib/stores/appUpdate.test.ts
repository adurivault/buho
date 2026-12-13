import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({ newer: false }));
vi.mock('$app/state', () => ({
    updated: { check: vi.fn(async () => state.newer) },
}));

import { appUpdate, recoverFromStaleChunk } from './appUpdate.svelte.ts';

function navigation(type: NavigationTimingType) {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type } as PerformanceNavigationTiming,
    ]);
}

describe('recoverFromStaleChunk', () => {
    beforeEach(() => {
        state.newer = true;
        appUpdate.needsReload = false;
        navigation('navigate');
    });

    it('reloads into the new version when the tab holds nothing to lose', async () => {
        const reload = vi.fn();
        expect(await recoverFromStaleChunk(() => false, reload)).toBe('reloaded');
        expect(reload).toHaveBeenCalledOnce();
        expect(appUpdate.needsReload).toBe(false);
    });

    it('asks instead when a reload would throw away the visitor’s own data', async () => {
        const reload = vi.fn();
        expect(await recoverFromStaleChunk(() => true, reload)).toBe('asked');
        expect(reload).not.toHaveBeenCalled();
        expect(appUpdate.needsReload).toBe(true);
        expect(appUpdate.losesData).toBe(true);
    });

    it('leaves a failure alone when no newer version is live', async () => {
        // Offline, or a flaky connection: a reload would not bring the chunk back.
        state.newer = false;
        const reload = vi.fn();
        expect(await recoverFromStaleChunk(() => false, reload)).toBe('not-stale');
        expect(reload).not.toHaveBeenCalled();
        expect(appUpdate.needsReload).toBe(false);
    });

    it('does not reload twice in a row, so a host still serving the old page cannot loop it', async () => {
        navigation('reload');
        const reload = vi.fn();
        expect(await recoverFromStaleChunk(() => false, reload)).toBe('asked');
        expect(reload).not.toHaveBeenCalled();
        // Nothing imported, so nothing to warn about losing.
        expect(appUpdate.losesData).toBe(false);
    });
});
