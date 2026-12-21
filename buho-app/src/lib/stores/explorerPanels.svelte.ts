import type { ModuleId } from '#lib/data/modules.ts';

/**
 * Which half of each Explorer is folded away, leaving its width to the other:
 * the timeline on the left, or what sits beside it on the right. Never both.
 *
 * Kept outside the page so that leaving for a guide and coming back finds the
 * Explorer laid out the same, and per module, since the half worth the whole
 * screen is not the same everywhere. In memory only, like the rail: a reload
 * starts with both halves again.
 */
export type PanelSide = 'left' | 'right';

const state = $state<Partial<Record<ModuleId, PanelSide>>>({});

export const explorerPanels = {
    /** The side folded on this module's Explorer, if any. */
    folded(module: ModuleId): PanelSide | null {
        return state[module] ?? null;
    },
};

/** Folds this side, or brings it back if it was folded. */
export function togglePanel(module: ModuleId, side: PanelSide): void {
    if (state[module] === side) delete state[module];
    else state[module] = side;
}

/** Both halves back on every Explorer. For tests. */
export function resetPanels(): void {
    for (const module of Object.keys(state) as ModuleId[]) delete state[module];
}
