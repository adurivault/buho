/**
 * Whose song it was.
 *
 * Apple's list of plays has a column for the artist and leaves it empty. The
 * other files of the export know: the library, which has titles and artists
 * apart, and three lists that write them together as "Artist - Title". So the
 * artist of a play is looked up by its title, and by its album or its day when
 * several artists have a song of that name.
 */

/** A title or a name as it is compared: accents, case and spacing left out. */
export const nameKey = (text: string): string =>
    text
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

/** What a list writes when a record has no artist of its own. */
const NO_ONE = /^(various artists|unknown artist|n\/a)$/i;

interface Credit {
    /** As the first file to name them spells it. */
    artist: string;
    /** How many times the export gives them this title. */
    times: number;
    albums: Set<string>;
    /** The days their song was played, 'YYYYMMDD'. */
    days: Set<string>;
}

/** What is known of a play when its artist is looked for. */
export interface Unsigned {
    title: string;
    album: string;
    /** The artist of what it was played from: an album's, or a playlist's curator. */
    container: string;
    /** 'YYYYMMDD'. */
    day: string;
}

export class ArtistIndex {
    readonly #byTitle = new Map<string, Map<string, Credit>>();
    readonly #described: { text: string; day: string }[] = [];

    add(title: string, artist: string, { album = '', day = '' } = {}): void {
        const name = artist.trim();
        const key = nameKey(title);
        if (!key || !name || NO_ONE.test(name)) return;
        const credits = this.#byTitle.get(key) ?? new Map<string, Credit>();
        this.#byTitle.set(key, credits);
        const credit = credits.get(nameKey(name)) ?? {
            artist: name,
            times: 0,
            albums: new Set<string>(),
            days: new Set<string>(),
        };
        credits.set(nameKey(name), credit);
        credit.times++;
        if (album) credit.albums.add(nameKey(album));
        if (day) credit.days.add(day);
    }

    /** Keep an "Artist - Title" for {@link settle}, which needs the titles to cut it. */
    describe(text: string, day = ''): void {
        this.#described.push({ text, day });
    }

    /**
     * Cut the descriptions in two. A name or a title can hold a dash of its own,
     * so the cut is the one that leaves a title the reader did play.
     */
    settle(played: ReadonlySet<string>): void {
        for (const { text, day } of this.#described.splice(0)) {
            for (let at = text.indexOf(' - '); at > 0; at = text.indexOf(' - ', at + 3)) {
                const title = text.slice(at + 3);
                if (!played.has(nameKey(title))) continue;
                this.add(title, text.slice(0, at), { day });
                break;
            }
        }
    }

    /** The artist of a play, null when nothing in the export says. */
    find({ title, album, container, day }: Unsigned): string | null {
        const named = NO_ONE.test(container) ? '' : container;
        const credits = [...(this.#byTitle.get(nameKey(title))?.values() ?? [])];
        if (credits.length === 0) return named || null;
        if (credits.length === 1) return credits[0].artist;
        const score = (credit: Credit) =>
            (nameKey(credit.artist) === nameKey(named) ? 4 : 0) +
            (album && credit.albums.has(nameKey(album)) ? 2 : 0) +
            (credit.days.has(day) ? 1 : 0);
        return credits.reduce((best, credit) => {
            const lead = score(credit) - score(best);
            return lead > 0 || (lead === 0 && credit.times > best.times) ? credit : best;
        }).artist;
    }
}
