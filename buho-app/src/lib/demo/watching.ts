import type { CsvRow } from '#lib/data/formats/csv.ts';
import type { ViewingColumn } from '#lib/data/sources/netflix/parser.ts';
import { pad } from '#lib/utils/dates.ts';
import { buildAgenda, instant, type Agenda } from './agenda';
import type { City } from './destinations';
import type { LifeDay, LifeOptions } from './life';
import { Random } from './random';

/**
 * What the demo person watched, as the rows of a Netflix export.
 *
 * It is watched where the agenda says they were home in the evening, on a train
 * or in bed with a cold, so the calendar's evenings agree. One series at a time,
 * two or three episodes a night, more when it is a good one, then a few days of
 * films before the next; the same comfort series comes back with every cold.
 * From the second flat on the account has a second profile, Noor's, since most
 * accounts have one.
 */

export interface WatchingOptions extends LifeOptions {
    agenda?: Agenda;
}

interface Series {
    name: string;
    /** Episodes of each season. */
    seasons: number[];
    /** Minutes an episode lasts. */
    minutes: number;
    /** How hard it is to stop, 0 to 1. */
    pull: number;
    /** Seasons with names of their own rather than numbers. */
    named?: string[];
}

/** All invented. */
const SERIES: Series[] = [
    { name: 'Department of Small Losses', seasons: [8, 8, 10], minutes: 48, pull: 0.85 },
    { name: 'Marrow Lane', seasons: [10, 10], minutes: 52, pull: 0.8 },
    { name: 'Low Orbit Motel', seasons: [10, 10, 10], minutes: 31, pull: 0.65 },
    { name: 'The Understudies', seasons: [12, 12, 12, 10], minutes: 24, pull: 0.6 },
    { name: 'Northbound 14', seasons: [6], minutes: 57, pull: 0.9, named: ['Limited Series'] },
    { name: 'Nine Kinds of Weather', seasons: [8, 8], minutes: 44, pull: 0.55 },
    { name: 'The Quiet Auction', seasons: [8], minutes: 55, pull: 0.75 },
    { name: 'Salt Ledger', seasons: [10, 8, 8], minutes: 50, pull: 0.7 },
    { name: 'Glasshouse Nights', seasons: [6, 6], minutes: 42, pull: 0.5 },
    { name: 'Bread and Thunder', seasons: [8, 8, 8], minutes: 38, pull: 0.45 },
    { name: 'Tidewater Exchange', seasons: [10], minutes: 46, pull: 0.6 },
    { name: 'A Field Guide to Neighbours', seasons: [10, 12], minutes: 22, pull: 0.55 },
    { name: 'The Fourth Lighthouse', seasons: [8, 6], minutes: 54, pull: 0.85 },
    { name: 'Second Helpings', seasons: [6, 6, 6], minutes: 34, pull: 0.3 },
    { name: 'Halfway to Ostend', seasons: [6], minutes: 49, pull: 0.7, named: ['Limited Series'] },
    { name: 'Civil Twilight', seasons: [10, 10], minutes: 45, pull: 0.75 },
    { name: 'The Parrot Did It', seasons: [8, 8], minutes: 27, pull: 0.5 },
    { name: 'Unreliable Bridges', seasons: [6, 6], minutes: 41, pull: 0.25 },
    { name: 'Cold Harbour Road', seasons: [8], minutes: 58, pull: 0.8 },
    { name: 'Everyone at the Lake', seasons: [8, 8], minutes: 36, pull: 0.65 },
    {
        name: 'Orchard Street',
        seasons: [9, 9],
        minutes: 47,
        pull: 0.6,
        named: ['The Flood', 'The Harvest'],
    },
    { name: 'The Cartographers', seasons: [10], minutes: 53, pull: 0.5 },
    { name: 'Small Hours Radio', seasons: [8, 8], minutes: 29, pull: 0.55 },
    { name: 'Vanishing Point Café', seasons: [6, 8], minutes: 33, pull: 0.4 },
    { name: 'The Winter Caretaker', seasons: [8], minutes: 51, pull: 0.9 },
    { name: 'Two Platforms Over', seasons: [10, 10], minutes: 25, pull: 0.5 },
];
/** The one that comes back with every cold. */
const COMFORT: Series = {
    name: 'Kettle & Co.',
    seasons: [22, 22, 20, 20],
    minutes: 22,
    pull: 0.8,
};
const NOOR_SERIES: Series[] = [
    { name: 'The Seaside Bake', seasons: [10, 10, 10, 10], minutes: 57, pull: 0.35 },
    { name: 'Crown of Reeds', seasons: [8, 8], minutes: 56, pull: 0.75 },
    { name: 'House Swap Hotline', seasons: [12, 12], minutes: 41, pull: 0.4 },
    { name: 'The Fourth Lighthouse', seasons: [8, 6], minutes: 54, pull: 0.85 },
    { name: 'Pattern and Thread', seasons: [6, 6], minutes: 39, pull: 0.3 },
];

/** What the next one is called, once the lists above are through. */
const LATER_FIRST = [
    'Copper',
    'Paper',
    'Velvet',
    'Northern',
    'Quarter',
    'Hollow',
    'Marble',
    'Lantern',
    'Ferry',
    'Cinder',
];
const LATER_LAST = [
    'Parish',
    'Dominion',
    'Precinct',
    'Orchestra',
    'Motorway',
    'Verdict',
    'Frequency',
    'Kitchen',
    'Observatory',
    'Inheritance',
];

const FILM_FIRST = [
    'The Last Ferry to',
    'Letters from',
    'A Summer in',
    'Goodbye,',
    'The Road Past',
    'Midnight in',
    'Nobody Leaves',
    'Back to',
    'The Thief of',
    'Winter over',
];
/** Places that do not exist, so neither do the films. */
const FILM_PLACES = [
    'Vellmar',
    'Santa Orla',
    'Brackwater',
    'Port Ellery',
    'Montrevaux',
    'Lower Ashby',
    'Karsholm',
    'Tremonte',
];

const EPISODE_FIRST = [
    'The Long',
    'A Borrowed',
    'The Second',
    'An Open',
    'The Missing',
    'A Quiet',
    'The Wrong',
    'The Last',
    'A Better',
    'The Empty',
    'One More',
    'The Other',
];
const EPISODE_LAST = [
    'Room',
    'Key',
    'Tide',
    'Supper',
    'Witness',
    'Winter',
    'Staircase',
    'Letter',
    'Promise',
    'Train',
    'Garden',
    'Alibi',
    'Photograph',
    'Goodbye',
    'Signal',
    'Umbrella',
];

const TV = 'Google Chromecast Streaming Stick';
const LAPTOP = 'Netflix Chrome MAC (Cadmium)';
const TABLET = 'Apple iPad Air';
const PHONE = 'Apple iPhone 13';

/** Every city abroad; the others are in France, like home. */
const COUNTRY: Partial<Record<City, string>> = {
    rome: 'IT (Italy)',
    venice: 'IT (Italy)',
    barcelona: 'ES (Spain)',
    malaga: 'ES (Spain)',
    ronda: 'ES (Spain)',
    seville: 'ES (Spain)',
    cordoba: 'ES (Spain)',
    granada: 'ES (Spain)',
    lisbon: 'PT (Portugal)',
    porto: 'PT (Portugal)',
    london: 'GB (United Kingdom)',
    amsterdam: 'NL (Netherlands)',
    berlin: 'DE (Germany)',
    munich: 'DE (Germany)',
    vienna: 'AT (Austria)',
    budapest: 'HU (Hungary)',
    athens: 'GR (Greece)',
    naxos: 'GR (Greece)',
    santorini: 'GR (Greece)',
    marrakech: 'MA (Morocco)',
    newyork: 'US (United States)',
    tokyo: 'JP (Japan)',
    kyoto: 'JP (Japan)',
    hiroshima: 'JP (Japan)',
    osaka: 'JP (Japan)',
};
const HOME_COUNTRY = 'FR (France)';

/** A series part-watched: where the next episode is. */
interface Progress {
    series: Series;
    season: number;
    episode: number;
}

type Row = CsvRow<ViewingColumn>;

/** "00:48:30" */
const length = (minutes: number) => {
    const seconds = Math.max(1, Math.round(minutes * 60));
    return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
};

/** The export's clock: UTC, to the second. */
function stamp(agenda: Agenda, minute: number): string {
    const whole = Math.floor(minute);
    const at = instant(agenda, whole).getTime() + (minute - whole) * 60_000;
    return new Date(at).toISOString().slice(0, 19).replace('T', ' ');
}

/** Someone on the account, and what they are in the middle of. */
class Viewer {
    readonly rows: Row[] = [];
    /** When the last sitting ended: nobody watches two things at once. */
    free = 0;
    #at: Progress | null = null;
    #resting = 0;
    readonly #left: Series[];
    #comfort = 0;
    /** What stopped halfway, to finish next time. */
    #unfinished: { title: string; minutes: number } | null = null;

    constructor(
        readonly profile: string,
        private readonly catalog: Series[],
        private readonly random: Random,
        private readonly agenda: Agenda
    ) {
        this.#left = random.shuffle([...catalog]);
    }

    #put(
        from: number,
        minutes: number,
        title: string,
        device: string,
        country: string,
        auto: boolean
    ) {
        this.rows.push({
            'Profile Name': this.profile,
            'Start Time': stamp(this.agenda, from),
            Duration: length(minutes),
            Attributes: auto ? 'Autoplayed: user action: None; ' : '',
            Title: title,
            'Supplemental Video Type': '',
            'Device Type': device,
            Country: country,
        });
        this.free = from + minutes;
    }

    /** The same name for the same episode, whenever it is watched. */
    #episodeTitle({ series, season, episode }: Progress): string {
        const n = SERIES.indexOf(series) * 7 + series.name.length * 13 + season * 31 + episode * 5;
        const name = `${EPISODE_FIRST[n % EPISODE_FIRST.length]} ${EPISODE_LAST[(n * 7 + episode) % EPISODE_LAST.length]}`;
        const label = series.named?.[season] ?? `Season ${season + 1}`;
        return `${series.name}: ${label}: ${name} (Episode ${episode + 1})`;
    }

    #next(): Progress {
        if (this.#at) return this.#at;
        // Once everything has been seen, a favourite comes round again now and then.
        const series =
            this.#left.pop() ??
            (this.random.bool(0.12) ? this.random.pick(this.catalog) : this.#another());
        return (this.#at = { series, season: 0, episode: 0 });
    }

    /** A series nobody has started yet, or a season more of one. */
    #another(): Series {
        const { random } = this;
        const [minutes, episodes] = random.pick([
            [26, 10],
            [34, 8],
            [45, 10],
            [53, 8],
        ]);
        return {
            name: `${random.pick(LATER_FIRST)} ${random.pick(LATER_LAST)}`,
            seasons: Array.from({ length: random.int(1, 3) }, () => episodes),
            minutes,
            pull: random.range(0.3, 0.85),
        };
    }

    /** Move on an episode; a series that ends leaves a few days without one. */
    #advance() {
        const at = this.#at!;
        at.episode += 1;
        if (at.episode < at.series.seasons[at.season]) return;
        at.episode = 0;
        at.season += 1;
        if (at.season < at.series.seasons.length && !this.random.bool(0.2)) return;
        this.#at = null;
        this.#resting = this.random.int(0, 5);
    }

    film(from: number, until: number, device: string, country: string) {
        const title = `${this.random.pick(FILM_FIRST)} ${this.random.pick(FILM_PLACES)}`;
        const minutes = this.random.range(82, 138);
        const watched = Math.min(minutes, until - from);
        if (watched < 5) return;
        // Given up on after ten minutes, now and then.
        this.#put(
            from,
            this.random.bool(0.12) ? Math.min(watched, this.random.range(4, 25)) : watched,
            title,
            device,
            country,
            false
        );
    }

    /** An evening in front of a series: an episode, then whatever the next one's pull is. */
    episodes(from: number, until: number, device: string, country: string, comfort = false) {
        const { random } = this;
        let at = from;
        if (this.#unfinished && !comfort) {
            const { title, minutes } = this.#unfinished;
            this.#unfinished = null;
            this.#put(at, minutes, title, device, country, false);
            at = this.free + random.range(0.1, 2);
        }
        for (let first = true; at < until - 5; first = false) {
            const progress = comfort ? this.#comfortEpisode() : this.#next();
            const { pull, minutes } = progress.series;
            if (!first && !random.bool(0.3 + pull * 0.55)) return;
            const title = this.#episodeTitle(progress);
            const auto = !first && random.bool(0.75);
            const whole = minutes * random.range(0.93, 1.04);
            // Bedtime, or sleep, cuts the last one short.
            const watched = random.bool(0.07) ? whole * random.range(0.2, 0.7) : whole;
            const kept = Math.min(watched, until - at + 10);
            this.#put(at, kept, title, device, country, auto);
            at = this.free + (auto ? random.range(0.08, 0.3) : random.range(0.5, 9));
            if (comfort) continue;
            this.#advance();
            if (kept < whole * 0.85) {
                this.#unfinished = { title, minutes: whole - kept };
                return;
            }
            if (!this.#at) return;
        }
    }

    #comfortEpisode(): Progress {
        let episode = this.#comfort++;
        let season = 0;
        while (episode >= COMFORT.seasons[season]) {
            episode -= COMFORT.seasons[season];
            season = (season + 1) % COMFORT.seasons.length;
        }
        return { series: COMFORT, season, episode };
    }

    /** Whether tonight is one of the days without a series. */
    rests(): boolean {
        if (this.#at || this.#resting <= 0) return false;
        this.#resting -= 1;
        return true;
    }
}

/** Every row of the export's `ViewingActivity.csv`, latest first as Netflix has them. */
export function generateViewings(options: WatchingOptions = {}): Row[] {
    const agenda = options.agenda ?? buildAgenda(options);
    const { days, episodes } = agenda;
    const random = new Random((options.seed ?? 20261122) + 11);
    const alex = new Viewer('Alex', SERIES, random, agenda);
    const noor = new Viewer('Noor', NOOR_SERIES, random, agenda);

    /** Dark evenings are for series, light ones for outside. */
    const season = (day: LifeDay) =>
        0.5 + 0.16 * Math.cos((day.start.getMonth() / 12) * 2 * Math.PI);

    for (const episode of episodes) {
        const index = Math.floor(episode.from / 1440);
        const day = days[index];
        if (!day) continue;
        const country = (day.trip && COUNTRY[day.trip.city]) ?? HOME_COUNTRY;

        // Downloaded before a long train.
        if (episode.type === 'move') {
            if (episode.mode === 'train' && episode.to - episode.from > 70 && random.bool(0.6)) {
                const from = Math.max(alex.free, episode.from + random.range(8, 30));
                alex.episodes(from, episode.to - 10, TABLET, country);
            }
            continue;
        }
        if (episode.activity !== 'home') continue;

        // A cold: the sofa, from the morning on.
        if (day.kind === 'sick') {
            const from = Math.max(alex.free, episode.from + random.range(40, 120));
            if (episode.to - from > 60) alex.episodes(from, episode.to - 30, LAPTOP, country, true);
            continue;
        }

        // The evenings a stay covers: one that starts on a Friday can run to Sunday.
        for (let night = index; night * 1440 + 19 * 60 < episode.to; night += 1) {
            const evening = days[night];
            if (!evening) break;
            const weekend = [0, 5, 6].includes(evening.weekday);
            const opens = night * 1440 + 60 * random.normal(20.6, 0.8);
            const from = Math.max(alex.free, episode.from + random.range(15, 60), opens);
            const until = Math.min(episode.to - random.range(5, 30), night * 1440 + 26 * 60);
            if (until - from < 25) continue;
            const device = evening.trip
                ? TABLET
                : random.bool(evening.phase === 'B' ? 0.86 : 0.25)
                  ? TV
                  : random.bool(0.8)
                    ? LAPTOP
                    : PHONE;
            const wants = evening.trip ? 0.3 : season(evening) + (weekend ? 0.08 : 0);
            if (!random.bool(wants)) continue;
            if (alex.rests() || random.bool(weekend ? 0.16 : 0.03)) {
                alex.film(from, until, device, country);
            } else {
                alex.episodes(from, until, device, country);
            }
        }
    }

    // Noor's evenings are her own: a few a week, whether Alex is in or not.
    days.forEach((day, index) => {
        if (day.phase !== 'B' || day.trip || !random.bool(day.weekday === 0 ? 0.6 : 0.32)) return;
        const from = index * 1440 + 60 * random.normal(day.weekday === 0 ? 16.5 : 18.8, 0.9);
        const until = from + random.range(50, 170);
        const device = random.pick([TABLET, TABLET, PHONE, TV]);
        if (random.bool(0.12)) noor.film(from, until, device, HOME_COUNTRY);
        else noor.episodes(from, until, device, HOME_COUNTRY);
    });

    const end = stamp(agenda, days.length * 1440);
    return [...alex.rows, ...noor.rows]
        .filter((row) => row['Start Time'] < end)
        .sort((a, b) => (a['Start Time'] < b['Start Time'] ? 1 : -1));
}
