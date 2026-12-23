import { SEASON_WORDS, type TitleParts } from '../watching';

/**
 * What a Prime Video title says: the episode, a hyphen, the series and its
 * season, "Low Tide-The Harbour - Season 2", or just the film.
 *
 * That hyphen has no spaces around it, and neither has the one of a name like
 * "Spider-Man": which of them parts the episode from the series takes the other
 * titles of the export to tell, so they are all read together.
 */

/** "(4K UHD)", "[Ultra HD]" at the end of a title. */
const QUALITY = /\s*[([](?:4k|uhd|ultra hd|hd|sd)\b[^)\]]*[)\]]\s*$/i;

/** " - Season 2", ", Season #2", " S2", " The Complete Second Season", at the end of one. */
const SEASON = new RegExp(
    String.raw`(\s+-\s+|\s*,\s*|\s+)((?:${SEASON_WORDS})\s*#?\d+|s\d{1,2}|the (?:complete )?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|final) season)$`,
    'iu'
);

const HYPHEN = /(?<=\S)[-–—](?=\S)/g;

interface Split {
    /** The title without its season. */
    base: string;
    season: string | null;
    /** What follows each hyphen that could part the episode from the series, the longest first. */
    tails: string[];
}

function split(title: string): Split {
    const whole = title.replace(QUALITY, '').trim();
    const season = SEASON.exec(whole);
    const base = season ? whole.slice(0, season.index) : whole;
    const tails = [...base.matchAll(HYPHEN)].map(({ index }) => base.slice(index + 1));
    // "Open Season 3" is a film: a season set apart by nothing needs an episode before it.
    if (season && tails.length === 0 && season[1].trim() === '') {
        return { base: whole, season: null, tails };
    }
    return { base, season: season?.[2] ?? null, tails };
}

/**
 * Of what follows each hyphen of a title that has a season, the series: the
 * shortest, or a longer one the other episodes have as well.
 */
function seriesIn(tails: string[], times: Map<string, number>): string | undefined {
    const shortest = tails.at(-1);
    if (shortest === undefined) return undefined;
    const enough = Math.max(2, times.get(shortest)! / 2);
    return tails.find((tail) => times.get(tail)! >= enough) ?? shortest;
}

/** Every title of an export, taken apart. */
export function readTitles(titles: Iterable<string>): Map<string, TitleParts> {
    const splits = new Map([...new Set(titles)].map((title) => [title, split(title)]));

    /** How many different episodes each possible series has. */
    const times = new Map<string, number>();
    const byBase = new Map([...splits.values()].map((title) => [title.base, title]));
    for (const { tails } of byBase.values()) {
        for (const tail of tails) times.set(tail, (times.get(tail) ?? 0) + 1);
    }

    const seriesOf = new Map<Split, string>();
    for (const title of splits.values()) {
        if (title.season) seriesOf.set(title, seriesIn(title.tails, times) ?? title.base);
    }
    // Not every episode has its season. One is told from a film by a series known
    // from elsewhere, or by several titles ending on the same few words: on one
    // word, "Spider-Man" and "Ant-Man" would be episodes of "Man".
    const known = new Set(seriesOf.values());
    for (const title of splits.values()) {
        if (title.season) continue;
        const series =
            title.tails.find((tail) => known.has(tail)) ??
            title.tails.find((tail) => tail.includes(' ') && times.get(tail)! > 1);
        if (series) seriesOf.set(title, series);
    }

    return new Map(
        [...splits].map(([title, parts]): [string, TitleParts] => {
            const series = seriesOf.get(parts);
            if (series === undefined) {
                return [
                    title,
                    {
                        showTitle: parts.base,
                        kind: 'film',
                        season: null,
                        episode: null,
                        episodeNumber: null,
                    },
                ];
            }
            return [
                title,
                {
                    showTitle: series.trim(),
                    kind: 'series',
                    season: parts.season,
                    episode: parts.base.slice(0, -series.length - 1).trim() || null,
                    // Only ever in the episode's name, when it has no other.
                    episodeNumber: null,
                },
            ];
        })
    );
}
