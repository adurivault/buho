import { DAY_MS } from '#lib/utils/dates.ts';
import ROUTES from './routes.json';
import { DESTINATIONS, type City } from './destinations';
import { atMinute, lifeDays, type LifeDay, type LifeOptions, type Trip } from './life';
import { FERRIES, FLIGHTS, RAILS, type Flight, type Line } from './lines';
import { Random } from './random';

/**
 * The life, hour by hour: every day of `life.ts` turned into stays and the
 * journeys between them, on real streets.
 *
 * The watch, the location history and the Google activity are all read off
 * this one agenda, so they agree to the minute: the run in the steps is the
 * loop on the map, the night out ends with a walk home at two, the hike is a
 * drive to Fontainebleau and twenty thousand steps.
 *
 * Journeys follow geometry fetched once from OpenStreetMap routing
 * (`scripts/fetch-demo-routes.mjs`, saved in `routes.json`): walks and rides
 * take the streets, the métro hops from station to station, trains, ferries and
 * planes follow the lines of `lines.ts`.
 *
 * Minutes count from the first day's local midnight, and run past 1440 into
 * the next day — `atMinute` turns them back into instants on the local clock.
 * They are read off the clock on the wall wherever the person is: a night in
 * Tokyo is at night. A flight there puts the clock forward on the way
 * (`Move.shift`), and lands that much later than it took.
 */

export type LatLon = [number, number];

export interface Place {
    id: string;
    lat: number;
    lon: number;
    /** Timeline's own labels, for the two places it knows by name. */
    semanticType?: 'Home' | 'Work';
    /** Minutes its clock is ahead of the one at home. */
    clock?: number;
}

/** What a stay is spent doing — the watch reads its rhythm off this. */
export type Activity =
    | 'sleep'
    | 'home'
    | 'work'
    | 'lunch'
    | 'friends'
    | 'bar'
    | 'cinema'
    | 'museum'
    | 'market'
    | 'park'
    | 'sight';

export type Mode = 'walk' | 'run' | 'bike' | 'metro' | 'car' | 'train' | 'ferry' | 'plane';

export interface Stay {
    type: 'stay';
    from: number;
    to: number;
    place: Place;
    activity: Activity;
}

export interface Move {
    type: 'move';
    from: number;
    to: number;
    mode: Mode;
    /** The way taken, start to end. */
    path: LatLon[];
    /** Metres along the way. */
    meters: number;
    /** How hard: a race is run harder than an easy loop. */
    effort?: number;
    /** Minutes the clock it leaves by is ahead of the one at home. */
    clock: number;
    /** Minutes the clock is put forward on the way: `to - from - shift` is how long it took. */
    shift: number;
}

export type Episode = Stay | Move;

export interface Agenda {
    days: LifeDay[];
    /** The first day's local midnight, which every minute counts from. */
    origin: LifeDay;
    episodes: Episode[];
}

/* ---------------------------------------------------------------- geometry */

function decodePolyline(encoded: string): LatLon[] {
    const points: LatLon[] = [];
    let index = 0;
    let lat = 0;
    let lon = 0;
    while (index < encoded.length) {
        for (const axis of [0, 1]) {
            let result = 0;
            let shift = 0;
            let byte: number;
            do {
                byte = encoded.charCodeAt(index++) - 63;
                result |= (byte & 0x1f) << shift;
                shift += 5;
            } while (byte >= 0x20);
            const delta = result & 1 ? ~(result >> 1) : result >> 1;
            if (axis === 0) lat += delta;
            else lon += delta;
        }
        points.push([lat / 1e5, lon / 1e5]);
    }
    return points;
}

export function meters(a: LatLon, b: LatLon): number {
    const k = Math.PI / 180;
    const x = (b[1] - a[1]) * k * Math.cos(((a[0] + b[0]) / 2) * k);
    const y = (b[0] - a[0]) * k;
    return Math.sqrt(x * x + y * y) * 6_371_000;
}

export function pathLength(path: LatLon[]): number {
    let total = 0;
    for (let i = 1; i < path.length; i += 1) total += meters(path[i - 1], path[i]);
    return total;
}

/** A smooth curve through `points`, a point every `step` metres or so. */
function smooth(points: LatLon[], step: number): LatLon[] {
    const out: LatLon[] = [];
    for (let i = 0; i < points.length - 1; i += 1) {
        const p0 = points[Math.max(0, i - 1)];
        const p1 = points[i];
        const p2 = points[i + 1];
        const p3 = points[Math.min(points.length - 1, i + 2)];
        const n = Math.max(1, Math.round(meters(p1, p2) / step));
        for (let k = 0; k < n; k += 1) {
            const t = k / n;
            const t2 = t * t;
            const t3 = t2 * t;
            const at = (axis: 0 | 1) =>
                0.5 *
                (2 * p1[axis] +
                    (-p0[axis] + p2[axis]) * t +
                    (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t2 +
                    (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * t3);
            out.push([at(0), at(1)]);
        }
    }
    out.push(points[points.length - 1]);
    return out;
}

/* ------------------------------------------------------------------ places */

type PlaceKey = keyof typeof ROUTES.places;

const place = (key: PlaceKey): Place => {
    const [lat, lon] = ROUTES.places[key];
    const semanticType = key.startsWith('home')
        ? 'Home'
        : key.startsWith('office')
          ? 'Work'
          : undefined;
    return { id: `demo-${key}`, lat, lon, semanticType };
};

const at = (p: Place): LatLon => [p.lat, p.lon];

/** Somewhere in a city away: a stop of its tour, or the bed, which is the first. */
const tourStop = (city: City, index: number): Place => {
    const [lat, lon] = ROUTES.tours[city][index];
    return { id: `demo-${city}-${index}`, lat, lon, clock: DESTINATIONS[city].clock };
};

/* ---------------------------------------------------------------- journeys */

const SPEED_KMH: Record<Mode, number> = {
    walk: 4.7,
    run: 10.5,
    bike: 15,
    metro: 22,
    car: 60,
    train: 150,
    ferry: 36,
    plane: 650,
};

/** On a motorway; the 60 km/h above is a car in town and round it. */
const MOTORWAY_KMH = 98;

const routeCache = new Map<string, LatLon[]>();
function route(key: string): LatLon[] | null {
    if (routeCache.has(key)) return routeCache.get(key)!;
    const encoded = (ROUTES.routes as Record<string, string>)[key];
    if (!encoded) return null;
    const path = decodePolyline(encoded);
    routeCache.set(key, path);
    return path;
}

/** A métro ride: on foot to the station, station to station underground, on foot again. */
function metroPath(from: Place, to: Place, line: keyof typeof ROUTES.metro): LatLon[] {
    const stations = ROUTES.metro[line] as LatLon[];
    const nearest = (p: Place) =>
        stations.reduce(
            (best, s, i) => (meters(s, at(p)) < meters(stations[best], at(p)) ? i : best),
            0
        );
    const a = nearest(from);
    const b = nearest(to);
    const hops = a <= b ? stations.slice(a, b + 1) : stations.slice(b, a + 1).reverse();
    return [at(from), ...hops, at(to)];
}

/** Which line a métro journey takes, by the two ends. */
function lineFor(from: string, to: string): keyof typeof ROUTES.metro {
    const ends = `${from} ${to}`;
    if (ends.includes('gareDuNord') || ends.includes('gareDeLest')) return 'line5';
    if (ends.includes('homeA') && ends.includes('saintLazare')) return 'line3';
    if (ends.includes('officeA')) return 'line3';
    if (ends.includes('homeA')) return 'line2';
    if (ends.includes('gareDeLyon')) return 'line5';
    return 'line7';
}

interface Journey {
    mode: Mode;
    path: LatLon[];
    /** When it is not the usual speed of the mode. */
    kmh?: number;
}

const reversed = (way: Journey): Journey => ({ ...way, path: way.path.slice().reverse() });

/** The way from one named place to another, by `mode`. */
function journey(fromKey: PlaceKey, toKey: PlaceKey, mode: Mode, random?: Random): Journey {
    const from = place(fromKey);
    const to = place(toKey);
    if (mode === 'metro') return { mode, path: metroPath(from, to, lineFor(fromKey, toKey)) };
    const profile = mode === 'bike' ? 'bike' : mode === 'car' ? 'car' : 'foot';
    // The same trip is not always taken by the same streets.
    const key = `${profile}:${fromKey}>${toKey}`;
    const variants = [key, `${key}~1`, `${key}~2`].filter((k) => route(k));
    const chosen = variants.length > 1 && random ? random.pick(variants) : variants[0];
    const fetched = chosen ? route(chosen) : null;
    const path = fetched ??
        route(`${profile}:${toKey}>${fromKey}`)?.slice().reverse() ?? [at(from), at(to)];
    return { mode, path };
}

/** How to get from home to somewhere in town: on foot when close, else by bike or métro. */
function modeTo(home: PlaceKey, to: PlaceKey, random: Random): Mode {
    const distance = meters(at(place(home)), at(place(to)));
    if (to === 'pigalle' && random.bool(0.5)) return 'metro';
    if (distance < 1600) return 'walk';
    if (!route(`foot:${home}>${to}`)) return 'bike';
    if (!route(`bike:${home}>${to}`)) return 'walk';
    return random.bool(distance > 3500 ? 0.85 : 0.6) ? 'bike' : 'walk';
}

/* ------------------------------------------------------------------ writer */

/**
 * Writes the agenda as it is lived: wherever the person is, they stay until
 * the next journey, so a night at home runs from the evening to the morning as
 * one stay instead of being cut at midnight.
 */
class Writer {
    readonly episodes: Episode[] = [];
    here: Place;
    since = 0;
    doing: Activity = 'sleep';

    constructor(start: Place) {
        this.here = start;
    }

    /** Spend the time until `minute` here, doing what was being done. */
    stayUntil(minute: number, next?: Activity) {
        if (minute > this.since) {
            this.episodes.push({
                type: 'stay',
                from: this.since,
                to: minute,
                place: this.here,
                activity: this.doing,
            });
            this.since = minute;
        }
        if (next) this.doing = next;
    }

    /** Change what is being done, without going anywhere. */
    switchTo(minute: number, activity: Activity) {
        this.stayUntil(minute, activity);
    }

    /** Leave at `minute` for `to`, arriving to do `then`. */
    go(minute: number, to: Place, { mode, path, kmh }: Journey, then: Activity, effort?: number) {
        const start = Math.max(minute, this.since);
        this.stayUntil(start);
        const length = pathLength(path);
        // Time spent without getting anywhere: a platform, a taxiway.
        const wait = mode === 'metro' ? 6 : mode === 'plane' ? 30 : 0;
        const usual = kmh ?? SPEED_KMH[mode];
        const pace = effort ? usual * (0.85 + 0.35 * effort) : usual;
        const clock = this.here.clock ?? 0;
        const shift = (to.clock ?? 0) - clock;
        const minutes = Math.max(3, (length / 1000 / pace) * 60 + wait) + shift;
        this.episodes.push({
            type: 'move',
            from: start,
            to: start + minutes,
            mode,
            path,
            meters: length,
            effort,
            clock,
            shift,
        });
        this.here = to;
        this.since = start + minutes;
        this.doing = then;
    }
}

/* --------------------------------------------------------------- the days */

export function buildAgenda(options: LifeOptions = {}): Agenda {
    const days = lifeDays(options);
    const random = new Random((options.seed ?? 20261122) + 7);
    const w = new Writer(place('homeA'));
    let late = false;
    /** How far into each trip's tour the sightseeing has got. */
    const toured = new Map<Trip, number>();

    days.forEach((day, index) => {
        const base = index * 1440;
        const m = (hour: number) => base + hour * 60;
        const home: PlaceKey = day.phase === 'A' ? 'homeA' : 'homeB';
        const office: PlaceKey = day.phase === 'A' ? 'officeA' : 'officeB';
        const lunch: PlaceKey = day.phase === 'A' ? 'lunchA' : 'lunchB';
        const bar: PlaceKey = day.phase === 'A' ? 'barA' : 'barB';
        const cinema: PlaceKey = day.phase === 'A' ? 'cinemaA' : 'cinemaB';

        // The move: the first morning in the new flat is a drive across town.
        if (day.phase === 'B' && w.here.id === 'demo-homeA' && day.kind !== 'holiday') {
            w.switchTo(m(9), 'home');
            w.go(m(10), place('homeB'), journey('homeA', 'homeB', 'car'), 'home');
        }

        const weekend = day.kind === 'weekend' || day.kind === 'holiday';
        const wake = late
            ? m(random.normal(9.6, 0.6))
            : weekend || day.kind === 'off' || day.kind === 'sick'
              ? m(random.normal(9, 0.7))
              : m(random.normal(day.kind === 'remote' ? 7.9 : 7.2, 0.25));
        w.switchTo(wake, 'home');
        late = false;

        const run = (hour: number) => {
            if (day.run === 'none' || day.trip) return;
            const key = day.run === 'short' ? 'runB' : 'longRunB';
            const loop = route(`foot:${key}`) ?? [at(w.here), at(w.here)];
            const part = (share: number) => loop.slice(0, Math.floor(loop.length * share));
            const effort =
                day.run === 'race' ? 1 : day.run === 'long' ? 0.55 : 0.6 + 0.3 * random.float();
            // The race is a half marathon: the long loop, twice and a half. The
            // Sundays before it get there by a half loop at a time.
            const path =
                day.run === 'race'
                    ? [...loop, ...loop, ...part(1 / 2)]
                    : day.run === 'long' && day.fitness > 0.68
                      ? [...loop, ...loop]
                      : day.run === 'long' && day.fitness > 0.45
                        ? [...loop, ...part(1 / 4), ...part(1 / 4).reverse()]
                        : loop;
            w.go(m(hour), place(home), { mode: 'run', path }, 'home', effort);
        };

        /** Out to `to` for `activity`, back home `minutes` later. */
        const outing = (from: number, to: PlaceKey, activity: Activity, back: number) => {
            const mode = modeTo(home, to, random);
            w.go(from, place(to), journey(home, to, mode, random), activity);
            w.go(back, place(home), journey(to, home, mode, random), 'home');
        };

        const evening = (from: number) => {
            for (const plan of day.outings) {
                const leave = Math.max(from, m(random.range(19.5, 20.8)));
                if (plan === 'bar') {
                    const where: PlaceKey = random.bool(0.55)
                        ? bar
                        : random.pick<PlaceKey>(['canal', 'bastille', 'marais', 'montmartre']);
                    const until = day.late ? random.range(25, 26.8) : random.range(22.8, 23.9);
                    outing(leave, where, 'bar', m(until));
                    late = day.late;
                } else if (plan === 'friends') {
                    const near: PlaceKey = day.phase === 'A' ? 'belleville' : 'montparnasseFriends';
                    const where = random.pick<PlaceKey>([
                        near,
                        near,
                        'pigalle',
                        'batignolles',
                        'saintGermain',
                        'marais',
                        'montreuil',
                        'boulogne',
                        'saintDenis',
                    ]);
                    outing(leave, where, 'friends', m(random.range(23, 24.3)));
                } else if (plan === 'walk') {
                    // Out and back on foot while it is light.
                    const where = random.pick<PlaceKey>(
                        day.phase === 'A'
                            ? ['canal', 'buttesS', 'pereLachaise', 'bastille', 'louvre']
                            : ['bercyVillage', 'luxembourg', 'gareDeLyon']
                    );
                    w.go(leave, place(where), journey(home, where, 'walk', random), 'park');
                    w.go(
                        w.since + random.range(5, 35),
                        place(home),
                        journey(where, home, 'walk', random),
                        'home'
                    );
                } else if (plan === 'cinema') {
                    const mode: Mode = day.phase === 'A' ? 'bike' : 'walk';
                    w.go(leave, place(cinema), journey(home, cinema, mode, random), 'cinema');
                    w.go(
                        w.since + random.range(120, 160),
                        place(home),
                        journey(cinema, home, mode, random),
                        'home'
                    );
                }
            }
        };

        switch (day.trip ? 'holiday' : day.kind) {
            case 'work': {
                if (day.phase === 'B' && day.run === 'short') run(random.range(6.6, 7) - 0.0);
                const mode: Mode = day.bike ? 'bike' : day.phase === 'A' ? 'metro' : 'walk';
                w.go(
                    Math.max(w.since + 25, m(random.normal(8.4, 0.25))),
                    place(office),
                    journey(home, office, mode, random),
                    'work'
                );
                if (random.bool(0.7)) {
                    w.go(
                        m(random.normal(12.5, 0.2)),
                        place(lunch),
                        journey(office, lunch, 'walk'),
                        'lunch'
                    );
                    w.go(
                        w.since + random.range(35, 60),
                        place(office),
                        journey(lunch, office, 'walk'),
                        'work'
                    );
                }
                w.go(
                    m(random.normal(18.5, 0.45)),
                    place(home),
                    journey(office, home, mode, random),
                    'home'
                );
                evening(w.since + 40);
                break;
            }
            case 'remote':
            case 'off': {
                if (day.run === 'short') run(random.range(7.8, 9));
                if (day.kind === 'remote' && !day.laidUp) {
                    // A break at lunch: the bakery and back.
                    w.go(
                        m(random.range(12.5, 13.3)),
                        place(bar),
                        journey(home, bar, 'walk'),
                        'market'
                    );
                    w.go(
                        w.since + random.range(8, 20),
                        place(home),
                        journey(bar, home, 'walk'),
                        'home'
                    );
                } else if (day.outings[0] === 'museum') {
                    museum(w, m(random.range(13, 14.5)), home, random);
                } else if (day.outings[0] === 'park') {
                    park(w, m(random.range(14, 15.5)), home, day, random);
                } else if (day.outings[0] === 'hike') {
                    hike(w, m(random.range(8.5, 9.5)), home, random);
                }
                evening(w.since + 60);
                break;
            }
            case 'weekend': {
                if (day.run === 'long' || day.run === 'race') run(random.range(9.5, 10.5));
                if (day.outings.includes('market')) {
                    const mode: Mode = day.phase === 'A' ? 'walk' : 'bike';
                    w.go(
                        Math.max(w.since + 20, m(random.range(10.3, 11.2))),
                        place('market'),
                        journey(home, 'market', mode, random),
                        'market'
                    );
                    w.go(
                        w.since + random.range(45, 80),
                        place(home),
                        journey('market', home, mode),
                        'home'
                    );
                }
                if (day.outings.includes('hike')) {
                    hike(w, m(random.range(8.5, 9.5)), home, random);
                }
                if (day.outings.includes('museum'))
                    museum(w, m(random.range(14, 15)), home, random);
                if (day.outings.includes('park'))
                    park(w, m(random.range(14.5, 16)), home, day, random);
                if (day.outings.includes('friends') || day.outings.includes('cinema')) {
                    evening(Math.max(w.since + 60, m(random.range(15, 18))));
                } else if (day.outings.includes('bar')) {
                    evening(w.since + 60);
                }
                break;
            }
            case 'holiday': {
                holiday(w, day, base, home, toured, random);
                break;
            }
            case 'sick': {
                if (random.bool(0.5) && !day.laidUp) {
                    // The pharmacy, round the corner.
                    w.go(m(random.range(11, 16)), place(bar), journey(home, bar, 'walk'), 'market');
                    w.go(
                        w.since + random.range(5, 12),
                        place(home),
                        journey(bar, home, 'walk'),
                        'home'
                    );
                }
                break;
            }
        }

        // Bed, unless the night is still going.
        if (!late) {
            const bedtime = weekend ? random.normal(24.2, 0.6) : random.normal(23.4, 0.45);
            w.switchTo(Math.max(w.since + 20, m(bedtime)), 'sleep');
        } else {
            w.switchTo(w.since + 15, 'sleep');
        }
    });

    w.stayUntil(days.length * 1440);
    return { days, origin: days[0], episodes: w.episodes };
}

/** An afternoon at a museum, on foot from home and back by bike. */
function museum(w: Writer, minute: number, home: PlaceKey, random: Random) {
    if (home === 'homeA') {
        w.go(minute, place('pompidou'), journey('homeA', 'pompidou', 'walk'), 'museum');
        w.go(
            w.since + random.range(70, 110),
            place('louvre'),
            journey('pompidou', 'louvre', 'walk'),
            'museum'
        );
        w.go(
            w.since + random.range(90, 150),
            place('homeA'),
            journey('louvre', 'homeA', 'walk'),
            'home'
        );
    } else {
        w.go(minute, place('luxembourg'), journey('homeB', 'luxembourg', 'walk'), 'park');
        w.go(
            w.since + random.range(30, 60),
            place('orsay'),
            journey('luxembourg', 'orsay', 'walk'),
            'museum'
        );
        w.go(
            w.since + random.range(90, 150),
            place('homeB'),
            journey('orsay', 'homeB', 'bike'),
            'home'
        );
    }
}

/**
 * A day out of Paris on foot: the gorges of Fontainebleau by car, or a train to
 * the forest of Chantilly or to Giverny, up the Seine.
 */
function hike(w: Writer, minute: number, home: PlaceKey, random: Random) {
    const start = Math.max(w.since + 20, minute);
    const choice = random.weightedIndex([0.5, 0.28, 0.22]);
    if (choice > 0) {
        const [at, station, loop] = (
            [
                ['chantilly', 'gareDuNord', 'foot:hikeChantilly'],
                ['vernon', 'saintLazare', 'foot:hikeVernon'],
            ] as const
        )[choice - 1];
        const { path, kmh } = RAILS[`paris>${at}`];
        const ride: Journey = { mode: 'train', path: smooth(path, 2000), kmh };
        w.go(start, place(station), journey(home, station, 'metro'), 'home');
        w.go(w.since + random.range(8, 20), place(at), ride, 'park');
        const walk: Journey = { mode: 'walk', path: route(loop) ?? [] };
        w.go(w.since + random.range(5, 15), place(at), walk, 'park');
        w.go(w.since + random.range(15, 45), place(station), reversed(ride), 'home');
        w.go(w.since + 5, place(home), journey(station, home, 'metro'), 'home');
        return;
    }
    const loop = route('foot:hikeFranchard') ?? [];
    w.go(start, place('franchard'), journey(home, 'franchard', 'car'), 'park');
    w.go(w.since + random.range(10, 25), place('franchard'), { mode: 'walk', path: loop }, 'park');
    w.switchTo(w.since + random.range(40, 70), 'park');
    w.go(
        w.since + random.range(30, 60),
        place('franchard'),
        { mode: 'walk', path: loop.slice().reverse() },
        'park'
    );
    w.go(w.since + random.range(15, 40), place(home), journey('franchard', home, 'car'), 'home');
}

/** A walk in a park: the Bois de Vincennes by bike, or round the corner; or a long ride. */
function park(w: Writer, minute: number, home: PlaceKey, day: LifeDay, random: Random) {
    const choice = random.weightedIndex([0.27, 0.2, 0.4, 0.13]);
    if (choice === 3) {
        // Out along the canal de l'Ourcq or round the Marne, and home for dinner.
        const path = route(day.phase === 'A' ? 'bike:rideA' : 'bike:rideB') ?? [];
        w.go(minute, place(home), { mode: 'bike', path, kmh: random.range(15, 18) }, 'home');
    } else if (choice === 0) {
        w.go(minute, place('vincennes'), journey(home, 'vincennes', 'bike', random), 'park');
        const loop = route('foot:walkVincennesA') ?? [];
        w.go(
            w.since + random.range(5, 15),
            place('vincennes'),
            { mode: 'walk', path: loop },
            'park'
        );
        w.go(
            w.since + random.range(15, 50),
            place(home),
            journey('vincennes', home, 'bike', random),
            'home'
        );
    } else if (choice === 1) {
        const loop = route(day.phase === 'A' ? 'foot:runA' : 'foot:runB') ?? [];
        w.go(minute, place(home), { mode: 'walk', path: loop }, 'home');
    } else {
        // An afternoon in one of the parks across town.
        const where = random.pick<PlaceKey>([
            'buttesS',
            'monceau',
            'villette',
            'pereLachaise',
            'luxembourg',
            'bercyVillage',
        ]);
        const mode = modeTo(home, where, random);
        w.go(minute, place(where), journey(home, where, mode, random), 'park');
        w.go(
            w.since + random.range(50, 140),
            place(home),
            journey(where, home, mode, random),
            'home'
        );
    }
}

/* -------------------------------------------------------------------- away */

/** One end of a journey away: somewhere with gates of its own, or home, which is null. */
interface End {
    city: string | null;
    bed: Place;
    home: PlaceKey;
}

/** A day of a trip: getting there, seeing it, going on or getting back. */
function holiday(
    w: Writer,
    day: LifeDay,
    base: number,
    home: PlaceKey,
    toured: Map<Trip, number>,
    random: Random
) {
    const trip = day.trip!;
    const { city, purpose } = trip;
    const m = (hour: number) => base + hour * 60;
    const bed = tourStop(city, 0);
    const there: End = { city, bed, home };
    const paris: End = { city: null, bed: place(home), home };
    const working = purpose === 'work';
    // Two or three days away are filled to the last hour; a week is not.
    const short =
        working ||
        (!trip.before && !trip.next && Date.parse(trip.to) - Date.parse(trip.from) < 3 * DAY_MS);
    const leaving = day.date === trip.to && !trip.next;
    let start = m(random.range(9.8, 10.8));

    if (meters(at(w.here), at(bed)) > 30_000) {
        if (leaving) return;
        const from = trip.before
            ? { city: trip.before, bed: tourStop(trip.before, 0), home }
            : paris;
        const hour = working ? random.range(6.8, 7.8) : random.range(8, trip.before ? 11 : 10);
        travel(w, m(hour), from, there, trip.mode, random);
        // In by the middle of the afternoon, there is still something to see.
        if (w.since > m(16) || working) return;
        start = w.since + random.range(30, 70);
        sightsee(w, trip, toured, start, random.int(1, 3), random);
        dinner(w, trip, m(random.range(19.3, 20.3)), random);
        return;
    }

    if (leaving) {
        const flight: Flight | undefined = FLIGHTS[city];
        const [early, late] = flight?.leaves ?? (short ? [15.5, 17] : [11, 15]);
        const leave = m(random.range(early, late));
        if (working) meeting(w, city, m(random.range(8.8, 9.3)), leave - 60);
        else if (leave > m(15)) {
            sightsee(w, trip, toured, start, random.int(1, 2), random);
        }
        travel(w, leave, there, paris, trip.back, random);
        return;
    }

    if (working) {
        meeting(w, city, m(random.range(8.8, 9.3)), m(random.range(17.3, 18.6)));
        dinner(w, trip, m(random.range(19.3, 20.3)), random);
        return;
    }

    const { excursions } = DESTINATIONS[city];
    if (excursions && random.bool(purpose === 'family' ? 0.35 : 0.25)) {
        excursion(w, there, random.pick(excursions), start - 60, random);
    } else {
        // At the parents', some days are for the sofa.
        const count = purpose === 'family' ? random.int(0, 3) : random.int(3, 5);
        sightsee(w, trip, toured, start, count, random);
    }
    if (random.bool(purpose === 'family' ? 0.1 : 0.55)) {
        dinner(w, trip, m(random.range(19.3, 20.6)), random);
    }
}

/** From one stop of a tour to another: on foot, or underground when it is far. */
function hop(trip: Trip, from: number, to: number): Journey {
    const { city } = trip;
    const path =
        route(`foot:${city}:${from}>${to}`) ??
        route(`foot:${city}:${to}>${from}`)?.slice().reverse() ??
        ([at(tourStop(city, from)), at(tourStop(city, to))] as LatLon[]);
    // There is no métro on an island.
    if (trip.mode === 'ferry' || pathLength(path) < 4500) return { mode: 'walk', path };
    return { mode: 'metro', path: every(path, 900) };
}

/** `path` with a point every `step` metres at most: the stations of a line that follows it. */
function every(path: LatLon[], step: number): LatLon[] {
    const kept = [path[0]];
    let since = 0;
    for (let i = 1; i < path.length - 1; i += 1) {
        since += meters(path[i - 1], path[i]);
        if (since < step) continue;
        kept.push(path[i]);
        since = 0;
    }
    kept.push(path[path.length - 1]);
    return kept;
}

/** Sightseeing: the next few stops of the tour, then back to the bed. */
function sightsee(
    w: Writer,
    trip: Trip,
    toured: Map<Trip, number>,
    minute: number,
    count: number,
    random: Random
) {
    const stops = ROUTES.tours[trip.city].length;
    // Not always from the first: the same city is come back to.
    let next = toured.get(trip) ?? random.int(1, stops - 1);
    if (next >= stops) next = 1;
    const last = Math.min(stops, next + count);
    let from = 0;
    for (let to = next; to < last; to += 1) {
        w.go(minute, tourStop(trip.city, to), hop(trip, from, to), 'sight');
        minute = w.since + random.range(40, 140);
        from = to;
    }
    toured.set(trip, last);
    if (from > 0) w.go(minute, tourStop(trip.city, 0), hop(trip, from, 0), 'home');
}

/** Dinner somewhere near, one of the first stops, unless the day is already over. */
function dinner(w: Writer, trip: Trip, minute: number, random: Random) {
    if (w.since > minute) return;
    const table = random.int(1, 2);
    w.go(minute, tourStop(trip.city, table), hop(trip, 0, table), 'lunch');
    w.go(w.since + random.range(70, 130), tourStop(trip.city, 0), hop(trip, table, 0), 'home');
}

/** At the client's, which is the first stop. */
function meeting(w: Writer, city: City, from: number, to: number) {
    const way = route(`foot:${city}:0>1`) ?? [];
    const back = route(`foot:${city}:1>0`) ?? way.slice().reverse();
    w.go(from, tourStop(city, 1), { mode: 'walk', path: way }, 'work');
    w.go(to, tourStop(city, 0), { mode: 'walk', path: back }, 'home');
}

/** A day somewhere else than where the trip sleeps, there and back. */
function excursion(
    w: Writer,
    from: End,
    { to, mode }: { to: string; mode: 'car' | 'train' },
    minute: number,
    random: Random
) {
    const city = from.city!;
    const [lat, lon] = (ROUTES.excursions as Record<string, number[]>)[to];
    const spot: Place = { id: `demo-${city}-${to}`, lat, lon, clock: from.bed.clock };
    const hours = random.range(180, 330);
    if (mode === 'car') {
        const out = route(`car:${city}>${to}`) ?? [at(from.bed), at(spot)];
        const back = route(`car:${to}>${city}`) ?? out.slice().reverse();
        w.go(minute, spot, { mode, path: out }, 'sight');
        w.go(w.since + hours, from.bed, { mode, path: back }, 'home');
        return;
    }
    const line = RAILS[`${city}>${to}`];
    const ride: Journey = { mode, path: smooth(line.path, 2000), kmh: line.kmh };
    const [platform, toPlatform] = gate(from, 'train');
    const [quay, toQuay] = gate({ ...from, city: to, bed: spot }, 'train');
    w.go(minute, platform, toPlatform, 'home');
    w.go(w.since + random.range(5, 20), quay, ride, 'home');
    w.go(w.since + 3, spot, reversed(toQuay), 'sight');
    w.go(w.since + hours, quay, toQuay, 'home');
    w.go(w.since + random.range(5, 20), platform, reversed(ride), 'home');
    w.go(w.since + 3, from.bed, reversed(toPlatform), 'home');
}

/** The station, the airport or the port a city is left by, and the way there from the bed. */
function gate({ city, bed, home }: End, mode: Mode, key?: PlaceKey): [Place, Journey] {
    if (!city) {
        // Across Paris: a taxi to the planes, the métro north, on foot or by bike to the rest.
        const by: Mode =
            mode === 'plane'
                ? 'car'
                : key === 'gareDuNord' || key === 'gareDeLest'
                  ? 'metro'
                  : home === 'homeA' && key === 'montparnasse'
                    ? 'bike'
                    : 'walk';
        return [place(key!), journey(home, key!, by)];
    }
    const [lat, lon] = (ROUTES.gates as Record<string, number[]>)[`${city}:${mode}`];
    const there: Place = { id: `demo-${city}-${mode}`, lat, lon, clock: bed.clock };
    const path = (route(`arrive:${city}:${mode}`) ?? [at(there), at(bed)]).slice().reverse();
    return [there, { mode: pathLength(path) < 3500 ? 'walk' : 'car', path }];
}

/** From one end to the other: by road, or by way of a station, an airport or a port at each. */
function travel(w: Writer, minute: number, from: End, to: End, mode: Trip['mode'], random: Random) {
    if (mode === 'car') {
        // The route to the parents' is under their name.
        const key = ({ city, home }: End) => (city === 'annecy' ? 'parents' : (city ?? home));
        const [a, b] = [key(from), key(to)];
        const path = route(`car:${a}>${b}`) ??
            route(`car:${b}>${a}`)?.slice().reverse() ?? [at(from.bed), at(to.bed)];
        drive(w, minute, to.bed, path, random);
        return;
    }

    const [a, b] = [from.city ?? 'paris', to.city ?? 'paris'];
    if (mode === 'plane') {
        const { airport, corridor, layover } = FLIGHTS[(to.city ?? from.city)!];
        const [left, out] = gate(from, mode, airport);
        const [landed, back] = gate(to, mode, airport);
        const outward = !from.city;
        w.go(minute, left, out, 'home');
        w.stayUntil(w.since + random.range(70, 115));
        // Every corridor is written from Paris; the way home reads it backwards.
        const flown = (points: LatLon[] | undefined) =>
            outward ? points : points?.slice().reverse();
        if (layover) {
            const hub: Place = {
                id: `demo-${layover.id}`,
                lat: layover.at[0],
                lon: layover.at[1],
                clock: layover.clock,
            };
            const [first, second] = outward
                ? [layover.corridor, corridor]
                : [corridor, layover.corridor];
            w.go(w.since, hub, flightPath(left, hub, flown(first), random), 'home');
            w.stayUntil(w.since + random.range(110, 170));
            w.go(w.since, landed, flightPath(hub, landed, flown(second), random), 'home');
        } else {
            w.go(w.since, landed, flightPath(left, landed, flown(corridor), random), 'home');
        }
        w.go(w.since + random.range(20, 45), to.bed, reversed(back), 'home');
        return;
    }

    const lines: Record<string, Line> = mode === 'ferry' ? FERRIES : RAILS;
    const line = lines[`${a}>${b}`] ?? lines[`${b}>${a}`];
    const smoothed = smooth(line.path, 4000);
    const path = lines[`${a}>${b}`] ? smoothed : smoothed.reverse();
    const [left, out] = gate(from, mode, line.station);
    const [landed, back] = gate(to, mode, line.station);
    w.go(minute, left, out, 'home');
    w.go(w.since + random.range(15, 35), landed, { mode, path, kmh: line.kmh }, 'home');
    w.go(w.since + 5, to.bed, reversed(back), 'home');
}

/** A long drive, with a stop at a service area every couple of hours. */
function drive(w: Writer, minute: number, to: Place, path: LatLon[], random: Random) {
    const kmh = pathLength(path) > 80_000 ? MOTORWAY_KMH : SPEED_KMH.car;
    const stint = random.range(1.9, 2.6) * kmh * 1000;
    let covered = 0;
    let from = 0;
    let left = pathLength(path);
    for (let i = 1; i < path.length; i += 1) {
        const step = meters(path[i - 1], path[i]);
        covered += step;
        left -= step;
        // Not worth stopping within an hour of getting there.
        if (covered < stint || left < kmh * 1000) continue;
        const [lat, lon] = path[i];
        const id = `demo-stop-${lat.toFixed(2)}-${lon.toFixed(2)}`;
        const stretch: Journey = { mode: 'car', path: path.slice(from, i + 1), kmh };
        w.go(minute, { id, lat, lon, clock: to.clock }, stretch, 'lunch');
        minute = w.since + random.range(15, 45);
        from = i;
        covered = 0;
    }
    w.go(minute, to, { mode: 'car', path: path.slice(from), kmh }, 'home');
}

/** A flight: the shortest way over the globe, or along a corridor. */
function flightPath(
    from: Place,
    to: Place,
    corridor: LatLon[] | undefined,
    random: Random
): Journey {
    const [a, b] = [at(from), at(to)];
    const path = smooth(corridor ? [a, ...corridor, b] : greatCircle(a, b, random), 25_000);
    return { mode: 'plane', path, kmh: pathLength(path) > 3_000_000 ? 830 : 650 };
}

/**
 * The shortest way from `a` to `b` over the globe, a little to one side of it: no
 * two flights are given quite the same track.
 */
function greatCircle(a: LatLon, b: LatLon, random: Random): LatLon[] {
    const rad = Math.PI / 180;
    const vector = ([lat, lon]: LatLon) => [
        Math.cos(lat * rad) * Math.cos(lon * rad),
        Math.cos(lat * rad) * Math.sin(lon * rad),
        Math.sin(lat * rad),
    ];
    const [u, v] = [vector(a), vector(b)];
    const angle = Math.acos(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]);
    const aside = random.normal(0, 0.035) * angle;
    const drift = random.normal(0, 0.012) * angle;
    // Square to the way there, to lean on.
    const side = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
    ].map((c) => c / Math.sin(angle));
    const count = 12;
    return Array.from({ length: count + 1 }, (_, i) => {
        const t = i / count;
        const lean = aside * Math.sin(Math.PI * t) + drift * Math.sin(2 * Math.PI * t);
        const [x, y, z] = [0, 1, 2].map(
            (k) =>
                (Math.sin((1 - t) * angle) * u[k] + Math.sin(t * angle) * v[k]) / Math.sin(angle) +
                lean * side[k]
        );
        return [Math.atan2(z, Math.hypot(x, y)) / rad, Math.atan2(y, x) / rad] as LatLon;
    });
}

/** The instant a minute of the agenda falls on. */
export function instant(agenda: Agenda, minute: number): Date {
    return atMinute(agenda.origin, minute);
}
