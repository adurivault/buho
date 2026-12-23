import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import type { ModuleId } from '#lib/data/modules.ts';
import { loadRows, useGuidePage } from '#lib/guide/page.testutil.ts';
import { load as health } from './health/guide/+page';
import { load as listening } from './listening/guide/+page';
import { load as messages } from './messages/guide/+page';
import { load as positions } from './positions/guide/+page';
import { load as steps } from './steps/guide/+page';

/** Where a module's guide address sends the reader, once these sources have brought rows. */
function target(load: () => void, module: ModuleId, rows: Record<string, number>): string | null {
    loadRows(module, rows);
    try {
        load();
    } catch (thrown) {
        if (isRedirect(thrown)) return thrown.location;
        throw thrown;
    }
    return null;
}

useGuidePage();

describe.each([
    ['listening', listening, 'spotify', 'deezer'],
    ['messages', messages, 'whatsapp', 'messenger'],
    ['positions', positions, 'google-timeline', 'strava'],
    ['steps', steps, 'garmin', 'apple-health'],
    ['health', health, 'garmin', 'oura'],
] as const)('the way into the %s guides', (module, load, first, other) => {
    it('opens the first guide before anything is loaded', () => {
        expect(target(load, module, {})).toBe(`/${module}/guide/${first}`);
    });

    it('opens the guide of the source with the most rows', () => {
        expect(target(load, module, { [first]: 10, [other]: 900 })).toBe(
            `/${module}/guide/${other}`
        );
    });
});
