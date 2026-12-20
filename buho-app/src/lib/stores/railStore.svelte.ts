/**
 * Whether the rail stands open, its glyphs with their words, or folds to the
 * glyphs alone.
 *
 * It depends on the page. A page that is read — the home, a guide, the
 * calendar — has room beside it, and an open rail is what tells somebody new
 * where they are: a calendar, a guide, an Explorer, inside this module. A wide
 * page (`NavPage.wide`), an Explorer, wants every pixel for its charts: there
 * the rail folds, and opens over the page on hover instead of pushing it.
 * A window too narrow to spare the width folds it everywhere.
 *
 * The rail's button overrides that for one kind of page at a time: folded on
 * the guides stays folded on the next guide, without touching the Explorers.
 * In memory only, like the theme: nothing is persisted, so a reload starts
 * from the defaults again.
 */

export type RailKind = 'reading' | 'wide';

/** Below this, the open rail would take too much of the page it sits beside. */
const ROOMY_QUERY = '(min-width: 1100px)';

function watch(): MediaQueryList | null {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
    return window.matchMedia(ROOMY_QUERY);
}

const query = watch();
const state = $state({
    roomy: query?.matches ?? true,
    chosen: { reading: null, wide: null } as Record<RailKind, boolean | null>,
});
query?.addEventListener?.('change', (event) => {
    state.roomy = event.matches;
});

export const railStore = {
    /** Whether the rail stands open on a page of this kind. */
    open(kind: RailKind): boolean {
        return state.chosen[kind] ?? (kind === 'reading' && state.roomy);
    },
};

/** Opens or folds the rail on every page of this kind, for the rest of the visit. */
export function setRailOpen(kind: RailKind, open: boolean): void {
    state.chosen[kind] = open;
}

/** Back to the defaults. For tests. */
export function resetRail(): void {
    state.chosen = { reading: null, wide: null };
}
