import type { DeviceFamily, ViewingKind } from '#lib/types/watching.ts';

/** What the exports of the streaming services have in common. */

/** What a title says it is, once taken apart. */
export interface TitleParts {
    showTitle: string;
    kind: ViewingKind;
    season: string | null;
    episode: string | null;
    episodeNumber: number | null;
}

/** "Season", in the languages the services write their titles in most. */
export const SEASON_WORDS =
    'season|series|saison|temporada|staffel|stagione|seizoen|säsong|sæson|sesong|sezon';

/**
 * Tried in order: a Chromecast is no Chrome, and an Android TV no phone. The
 * services name devices after their maker's model, so what none of these knows
 * is Other.
 */
const FAMILIES: [DeviceFamily, RegExp][] = [
    ['Console', /playstation|\bps ?[345]\b|xbox|nintendo|\bwii\b/i],
    [
        'TV',
        /\btvs?\b|apple ?tv|chromecast|roku|fire ?(tv|stick)|streaming stick|bravia|shield|mi ?box|set.?top|\bstb\b|smart ?tv|media ?room|blu.?ray|projector/i,
    ],
    ['Tablet', /ipad|tablet|\btab\b|kindle|fire hd/i],
    ['Phone', /iphone|ipod|phone|mobile|android/i],
    [
        'Computer',
        /\bpc\b|\bi?mac(book|mini|studio|pro|os|intosh|\d|\b)|windows|linux|chrome|safari|firefox|edge|opera|browser|cadmium|computer/i,
    ],
];

export const deviceFamily = (device: string): DeviceFamily =>
    FAMILIES.find(([, named]) => named.test(device))?.[0] ?? 'Other';
