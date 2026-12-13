/**
 * What to do when a deploy lands under an open tab and the tab then fails to
 * load a piece of itself.
 *
 * The service worker prevents most of this: it keeps serving the version a tab
 * was opened on, whole, until every tab is closed. Where there is none — a
 * private window, a first visit whose worker had not finished installing — a
 * chunk the tab asks for late (the map engine, DuckDB, a Garmin decoder) can be
 * gone from the host, and the only cure is loading the new version.
 *
 * SvelteKit already does that when the missing piece is a *page*: a failed
 * navigation checks `version.json` and falls back to a full load. The rest,
 * every `import()` inside a component, surfaces as Vite's `vite:preloadError`,
 * and is handled here the same way — with one difference. A full load throws
 * away everything in the tab, which in Buho means the visitor's imported
 * exports. So it happens on its own only when there is nothing to lose;
 * otherwise the visitor is told why the view broke and chooses.
 */

import { updated } from '$app/state';
import { trackChunkFailure } from '#lib/analytics.ts';

class AppUpdate {
    /**
     * A newer version is live and part of this page could not load because of
     * it, and the page did not reload on its own.
     */
    needsReload = $state(false);
    /** Whether that reload would cost the visitor what they imported. */
    losesData = $state(false);
}

export const appUpdate = new AppUpdate();

export type Recovery = 'reloaded' | 'asked' | 'not-stale';

/**
 * How long a document that was itself just reloaded is kept from reloading
 * again. If the host still hands out the old page for a moment after a deploy,
 * an automatic reload would land on the same missing chunk and go round; the
 * second time, the visitor is asked instead.
 */
const SETTLE_MS = 30_000;

function justReloaded(): boolean {
    const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return entry?.type === 'reload' && performance.now() < SETTLE_MS;
}

/**
 * Reload into the new version if that is safe, ask otherwise. Does nothing when
 * no newer version is live: then the chunk failed for another reason (offline,
 * a flaky connection) that a reload would not fix.
 */
export async function recoverFromStaleChunk(
    holdsOwnData: () => boolean,
    reload: () => void = () => location.reload()
): Promise<Recovery> {
    if (!(await updated.check())) return 'not-stale';
    const losesData = holdsOwnData();
    if (losesData || justReloaded()) {
        appUpdate.losesData = losesData;
        appUpdate.needsReload = true;
        return 'asked';
    }
    reload();
    return 'reloaded';
}

export function initStaleChunkRecovery(holdsOwnData: () => boolean): void {
    if (typeof window === 'undefined') return;
    // Not prevented: the `import()` that failed still rejects, so whatever
    // asked for the chunk shows its own failure while this decides.
    window.addEventListener('vite:preloadError', (event) => {
        trackChunkFailure(event.payload);
        void recoverFromStaleChunk(holdsOwnData);
    });
}
