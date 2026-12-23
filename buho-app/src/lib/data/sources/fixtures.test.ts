// Keeps the fixtures honest: each one must be claimed by its own parser and
// yield rows. A fixture that drifted from its format would otherwise keep
// passing every test that uses it, silently testing nothing.
//
// Default (jsdom) environment on purpose: the GPX/TCX reader uses the
// browser's DOMParser, as it does in the app.
import { describe, it, expect } from 'vitest';
import { readDrop, routeEntries } from './registry';
import { FIXTURE_SOURCES, fixtureEntries, type FixtureSource } from './fixtures.testutil';

const EXPECTED: Record<FixtureSource, { parser: string; dataset: keyof Rows }> = {
    spotify: { parser: 'spotify-json', dataset: 'plays' },
    appleMusic: { parser: 'apple-music', dataset: 'plays' },
    lastfm: { parser: 'lastfm-json', dataset: 'plays' },
    googleTimeline: { parser: 'google-timeline', dataset: 'positions' },
    arc: { parser: 'arc', dataset: 'positions' },
    dawarich: { parser: 'dawarich', dataset: 'positions' },
    googleActivity: { parser: 'google-activity', dataset: 'activity' },
    metaJson: { parser: 'meta-json', dataset: 'threads' },
    normalizedJson: { parser: 'normalized-json', dataset: 'threads' },
    whatsappText: { parser: 'whatsapp-text', dataset: 'threads' },
    telegramJson: { parser: 'telegram-json', dataset: 'threads' },
    strava: { parser: 'strava', dataset: 'positions' },
    appleHealth: { parser: 'apple-health', dataset: 'steps' },
    netflix: { parser: 'netflix', dataset: 'viewings' },
    primeVideo: { parser: 'prime-video', dataset: 'viewings' },
    appleTv: { parser: 'apple-tv', dataset: 'viewings' },
    fitbit: { parser: 'fitbit', dataset: 'steps' },
    oura: { parser: 'oura', dataset: 'sleep' },
};

type Rows = Pick<
    Awaited<ReturnType<typeof readDrop>>,
    'plays' | 'viewings' | 'positions' | 'activity' | 'threads' | 'steps' | 'sleep'
>;

describe.each(FIXTURE_SOURCES)('fixture: %s', (source) => {
    const { parser, dataset } = EXPECTED[source];

    it(`is claimed by ${parser}`, async () => {
        const { matched, unmatched } = await routeEntries(fixtureEntries(source));
        expect(unmatched).toEqual([]);
        expect([...matched.keys()].map((p) => p.id)).toEqual([parser]);
    });

    it(`yields ${dataset}`, async () => {
        const drop = await readDrop(fixtureEntries(source));
        expect(drop.failures).toEqual([]);
        expect(drop[dataset].length).toBeGreaterThan(0);
    });
});
