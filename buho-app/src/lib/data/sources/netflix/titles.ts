import { SEASON_WORDS, type TitleParts } from '../watching';

/** What a run of episodes is called: a season, or one of the names Netflix gives them. */
const SEASON = new RegExp(
    String.raw`^(?:(?:${SEASON_WORDS}|part|partie|parte|teil|volume|vol\.?|volumen|book|livre|libro|buch|chapter|chapitre|collection)\s*\d+|limited series|mini-?s[eé]rie|miniserie|s[eé]rie limitée|miniserie limitada)\b`,
    'iu'
);

/** "(Episode 3)" at the end of a title. */
const EPISODE =
    /\s*\((?:episode|épisode|episodio|episódio|folge|aflevering|avsnitt|afsnit|odcinek|bölüm|ep\.?)\s*(\d+)\)\s*$/iu;

/**
 * What a Netflix title says. The export has one string per sitting and nothing
 * else about it: "The Harbour: Season 2: Low Tide (Episode 3)" for an episode,
 * "Two Weeks in Lisbon" for a film, in the language of the account.
 */
export function readTitle(title: string): TitleParts {
    const numbered = EPISODE.exec(title);
    const episodeNumber = numbered ? Number(numbered[1]) : null;
    const parts = title.replace(EPISODE, '').split(': ');

    // Never the first: a title does not open on its season.
    let at = parts.findIndex((part, i) => i > 0 && SEASON.test(part));
    if (at < 0) {
        // A season with a name of its own: "Tides: Tides 2: Chapter One". It is
        // there when something stands between the series and its episode.
        if (parts.length > 2) at = 1;
        else if (numbered && parts.length === 2) {
            return series(parts[0], null, parts[1], episodeNumber);
        } else {
            return {
                showTitle: title.trim(),
                kind: 'film',
                season: null,
                episode: null,
                episodeNumber,
            };
        }
    }
    return series(
        parts.slice(0, at).join(': '),
        parts[at],
        parts.slice(at + 1).join(': '),
        episodeNumber
    );
}

const series = (
    show: string,
    season: string | null,
    episode: string,
    episodeNumber: number | null
): TitleParts => ({
    showTitle: show.trim(),
    kind: 'series',
    season: season?.trim() ?? null,
    episode: episode.trim() || null,
    episodeNumber,
});
