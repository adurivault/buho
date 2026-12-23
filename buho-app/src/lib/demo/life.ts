import { DAY_MS, localDate } from '#lib/utils/dates.ts';
import { DESTINATIONS, type City } from './destinations';
import { Random } from './random';

/**
 * The days the watch, location and activity samples are invented from.
 *
 * One person, one calendar: the same holidays, the same cold, the same nights
 * out, so loading several samples fills the cross-module calendar with days
 * where the modules agree — the trip shows in the positions, in the steps and
 * in what was searched beforehand.
 *
 * The life is deliberately uneven, because an even one draws a flat chart. It
 * runs four years in Paris and turns halfway: a first flat in the 11th and a
 * job by Saint-Lazare, then a move to the 13th, a few weeks between jobs, a new
 * one at Station F with two days a week at home, and a running habit that
 * builds up to a half marathon and lapses after it. On top of that come months
 * that feel like going out and months that do not, long evenings walked in
 * summer, six weeks on a sprained ankle, nights out, museum afternoons, hikes
 * outside Paris, a cold every winter and three weeks without the watch.
 *
 * It goes away often, and never quite the same way: a long journey each summer
 * from one stage to the next, a city or another continent in the autumn, the sea
 * in the spring, the parents' at Christmas and a few weekends besides, the odd
 * weekend in between, and two days somewhere for the second job.
 *
 * The life is fixed by a seed and an end day, so every generator asking for it
 * gets the same one.
 */

export interface LifeOptions {
    seed?: number;
    /** The day the life ends. Defaults to today, like the other samples. */
    until?: Date;
}

export type TripMode = 'train' | 'plane' | 'car' | 'ferry';

/**
 * A stretch of days spent somewhere else. A journey from place to place is
 * several of them, one after the other.
 */
export interface Trip {
    city: City;
    name: string;
    lat: number;
    lon: number;
    /** How it is reached, from home or from the stage before. */
    mode: TripMode;
    /** First and last day there, local "YYYY-MM-DD": the first is spent coming. */
    from: string;
    to: string;
    purpose: 'holiday' | 'family' | 'work';
    /** The stage before, and the one after; null is home. */
    before: City | null;
    next: City | null;
    /** How it goes home, from the last stage. */
    back: TripMode;
}

/**
 * - `work`: at the office. `remote`: working from home.
 * - `off`: a weekday with no work — between the two jobs.
 */
export type DayKind = 'work' | 'remote' | 'off' | 'weekend' | 'holiday' | 'sick';

/** What the day holds beyond its kind, decided once so every sample agrees. */
export type Outing = 'friends' | 'bar' | 'cinema' | 'museum' | 'market' | 'park' | 'hike' | 'walk';

export interface LifeDay {
    /** Local midnight. */
    start: Date;
    /** Local "YYYY-MM-DD". */
    date: string;
    /** 0 is Sunday, as `Date.getDay()`. */
    weekday: number;
    kind: DayKind;
    /** The first flat and job, or the second. */
    phase: 'A' | 'B';
    /** Where the day is spent, when it is spent away. */
    trip: Trip | null;
    /** What the day does besides; several on a weekend. */
    outings: Outing[];
    /** Out until well past midnight. */
    late: boolean;
    /** To work by bike rather than by métro or on foot. */
    bike: boolean;
    run: 'none' | 'short' | 'long' | 'race';
    /** 0 → 1 as the running habit builds up; the resting heart rate follows it. */
    fitness: number;
    /** On a sprained ankle: working from home, and going nowhere. */
    laidUp: boolean;
    /** The watch was lost for three weeks: no readings at all. */
    watchless: boolean;
    /** The phone's location history had a gap. */
    untracked: boolean;
}

export const LIFE_YEARS = 4;

/** A journey: where it stops, for how many days, and how it gets there. */
interface Itinerary {
    stages: [city: City, days: number, mode: TripMode][];
    /** How it comes home; the way it went when left out. */
    back?: TripMode;
}

/** One a summer, in this order. */
const SUMMERS: Itinerary[] = [
    {
        // Round Andalusia, in a hired car.
        stages: [
            ['malaga', 2, 'plane'],
            ['ronda', 1, 'car'],
            ['seville', 3, 'car'],
            ['cordoba', 2, 'car'],
            ['granada', 3, 'car'],
            ['malaga', 2, 'car'],
        ],
        back: 'plane',
    },
    {
        // Down the Danube and home over the Alps, all by train.
        stages: [
            ['munich', 3, 'train'],
            ['vienna', 3, 'train'],
            ['budapest', 4, 'train'],
            ['venice', 3, 'train'],
        ],
    },
    {
        stages: [
            ['tokyo', 5, 'plane'],
            ['kyoto', 5, 'train'],
            ['hiroshima', 2, 'train'],
            ['osaka', 4, 'train'],
        ],
        back: 'plane',
    },
    {
        stages: [
            ['athens', 3, 'plane'],
            ['naxos', 5, 'ferry'],
            ['santorini', 4, 'ferry'],
        ],
        back: 'plane',
    },
];

const AUTUMNS: Itinerary[] = [
    {
        stages: [
            ['lisbon', 4, 'plane'],
            ['porto', 3, 'train'],
        ],
        back: 'plane',
    },
    { stages: [['newyork', 8, 'plane']] },
    { stages: [['rome', 5, 'plane']] },
    { stages: [['marrakech', 5, 'plane']] },
];

const SPRINGS: Itinerary[] = [
    { stages: [['biarritz', 5, 'train']] },
    { stages: [['quiberon', 4, 'car']] },
    { stages: [['barcelona', 4, 'plane']] },
    { stages: [['marseille', 5, 'train']] },
];

/** From a Saturday, or the Friday before where it is worth a day off. */
const WEEKENDS: Itinerary[] = [
    { stages: [['annecy', 2, 'train']] },
    { stages: [['london', 3, 'train']] },
    { stages: [['etretat', 2, 'car']] },
    { stages: [['lille', 2, 'train']] },
    { stages: [['annecy', 3, 'train']] },
    { stages: [['lyon', 2, 'train']] },
    { stages: [['sarlat', 3, 'car']] },
    { stages: [['amsterdam', 3, 'train']] },
    { stages: [['strasbourg', 2, 'train']] },
    { stages: [['bordeaux', 2, 'train']] },
];

/** Two days with the clients of the second job. */
const WORK_TRIPS: Itinerary[] = [
    { stages: [['berlin', 2, 'plane']] },
    { stages: [['lyon', 2, 'train']] },
    { stages: [['berlin', 3, 'plane']] },
    { stages: [['london', 2, 'train']] },
];

/**
 * The instant `minute` minutes into the day, on the local clock: a day that
 * changes to or from summer time is still midnight to midnight. Minutes past
 * 1440 run into the next day, which is how a late night is written.
 */
export function atMinute(day: LifeDay, minute: number): Date {
    const { start } = day;
    return new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, Math.round(minute));
}

function addDays(date: Date, days: number): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Days from one local "YYYY-MM-DD" to another. */
function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** How warm and light the season is, 0 in January to 1 in July. */
export function summer(date: Date): number {
    return (1 - Math.cos(((date.getMonth() + date.getDate() / 31) / 12) * 2 * Math.PI)) / 2;
}

/**
 * Every trip of the life. Each is tried on a few dates and given up if none is
 * free: the ones that come once a year first, the weekends wherever there is room.
 */
function planTrips(
    random: Random,
    first: Date,
    last: Date,
    hired: string,
    taken: (date: string) => boolean
): Trip[] {
    const trips: Trip[] = [];
    const [start, end] = [localDate(first), localDate(last)];

    const plan = (
        { stages, back }: Itinerary,
        when: () => Date,
        purpose: Trip['purpose'] = 'holiday',
        apart = 5
    ): boolean => {
        const length = stages.reduce((sum, [, days]) => sum + days, 0);
        for (let attempt = 0; attempt < 8; attempt += 1) {
            const leaving = when();
            const [from, to] = [localDate(leaving), localDate(addDays(leaving, length - 1))];
            // A life cannot open halfway round a journey.
            if (from > end || to < start || (from < start && stages.length > 1)) continue;
            const [clearFrom, clearTo] = [
                localDate(addDays(leaving, -apart)),
                localDate(addDays(leaving, length - 1 + apart)),
            ];
            if (trips.some((trip) => trip.from <= clearTo && trip.to >= clearFrom)) continue;
            const dates = Array.from({ length }, (_, d) => localDate(addDays(leaving, d)));
            if (dates.some(taken)) continue;

            let day = 0;
            stages.forEach(([city, days, mode], index) => {
                const { name, lat, lon } = DESTINATIONS[city];
                trips.push({
                    city,
                    name,
                    lat,
                    lon,
                    mode,
                    from: dates[day],
                    to: dates[day + days - 1],
                    purpose,
                    before: stages[index - 1]?.[0] ?? null,
                    next: stages[index + 1]?.[0] ?? null,
                    back: back ?? stages[0][2],
                });
                day += days;
            });
            return true;
        }
        return false;
    };
    /** The first such weekday from `date` on; 6 is Saturday. */
    const next = (date: Date, weekday: number) => addDays(date, (weekday - date.getDay() + 7) % 7);

    let summers = 0;
    let autumns = 0;
    let springs = 0;
    for (let year = first.getFullYear(); year <= last.getFullYear(); year += 1) {
        plan(
            { stages: [['annecy', random.int(7, 10), 'car']] },
            () => new Date(year, 11, random.int(21, 23)),
            'family'
        );
        if (plan(SUMMERS[summers % 4], () => new Date(year, 6, random.int(8, 31)))) summers += 1;
        // From a Saturday, so the night flight home leaves on one too.
        if (plan(AUTUMNS[autumns % 4], () => next(new Date(year, 9, random.int(1, 22)), 6))) {
            autumns += 1;
        }
        if (plan(SPRINGS[springs % 4], () => new Date(year, 4, random.int(1, 24)))) springs += 1;
    }

    let working = 0;
    const hiredOn = addDays(first, daysBetween(start, hired));
    for (let on = addDays(hiredOn, 35); on < last; on = addDays(on, random.int(45, 75))) {
        const day = on;
        const tuesday = () => next(addDays(day, 7 * random.int(0, 2)), 2);
        if (plan(WORK_TRIPS[working % 4], tuesday, 'work', 2)) working += 1;
    }

    let weekends = 0;
    // Three weeks apart in the summer, two months or more in the winter.
    const pause = (on: Date) => Math.round(random.range(0.75, 1.25) * (72 - 48 * summer(on)));
    for (let on = addDays(first, 25); on < last; on = addDays(on, pause(on))) {
        const day = on;
        const { stages } = WEEKENDS[weekends % WEEKENDS.length];
        const [city, days] = stages[0];
        const saturday = () => next(addDays(day, 7 * random.int(0, 3)), days > 2 ? 5 : 6);
        if (plan({ stages }, saturday, city === 'annecy' ? 'family' : 'holiday', 3)) weekends += 1;
    }

    return trips.sort((a, b) => a.from.localeCompare(b.from));
}

/** Every day of the life, oldest first. */
export function lifeDays(options: LifeOptions = {}): LifeDay[] {
    const { seed = 20261122, until = new Date() } = options;
    const random = new Random(seed);

    const last = new Date(until.getFullYear(), until.getMonth(), until.getDate());
    const first = addDays(last, -Math.round(LIFE_YEARS * 365.25));
    const ago = (days: number) => addDays(last, -days);

    // The turn: a move a little before halfway, the new job three weeks later.
    const movedOn = ago(random.int(620, 670));
    const moved = localDate(movedOn);
    const hired = localDate(addDays(movedOn, random.int(18, 24)));
    const runningFrom = localDate(ago(random.int(290, 320)));
    const race = localDate(ago(random.int(45, 70)));
    const lostOn = ago(random.int(190, 230));
    const watchLost = localDate(lostOn);
    const watchFound = localDate(addDays(lostOn, random.int(18, 24)));

    // What the seasons do not decide, drawn apart so it moves nothing above.
    const moods = new Random(seed + 3);
    // The ankle goes in a February of the first flat, clear of trips and the move.
    const sprainYear = first.getFullYear() + (first.getMonth() >= 2 ? 2 : 1);
    const sprainedOn = new Date(sprainYear, 1, moods.int(1, 10));
    const sprained = localDate(sprainedOn);
    const healed = localDate(addDays(sprainedOn, moods.int(38, 46)));
    /** How much each month feels like going out, 0 to 1. */
    const drives = new Map<string, number>();
    const driveOn = (date: string) => {
        const month = date.slice(0, 7);
        if (!drives.has(month)) drives.set(month, moods.float());
        return drives.get(month)!;
    };

    // A cold every winter; a few days a year the phone stops recording.
    const colds = new Set<string>();
    const untracked = new Set<string>();
    for (let year = first.getFullYear(); year <= last.getFullYear(); year += 1) {
        const onset = new Date(year, random.int(0, 2), random.int(1, 26));
        for (let d = random.int(3, 6); d > 0; d -= 1) colds.add(localDate(addDays(onset, d)));
        for (let k = 0; k < 4; k += 1) {
            untracked.add(localDate(new Date(year, random.int(0, 11), random.int(1, 28))));
        }
    }

    // Away: anywhere but in bed with a cold, between two flats or on a bad ankle.
    const trips = planTrips(new Random(seed + 5), first, last, hired, (date) => {
        return (
            colds.has(date) ||
            (date >= sprained && date < healed) ||
            (date >= localDate(addDays(movedOn, -4)) && date < localDate(addDays(movedOn, 32))) ||
            Math.abs(daysBetween(date, race)) < 3
        );
    });
    const tripOn = (date: string) => trips.find((t) => t.from <= date && date <= t.to) ?? null;

    const days: LifeDay[] = [];
    const trainingDays = daysBetween(runningFrom, race);
    let runs = 0;
    for (let start = first; start <= last; start = addDays(start, 1)) {
        const date = localDate(start);
        const weekday = start.getDay();
        const phase = date < moved ? 'A' : 'B';
        const away = tripOn(date);
        const weekend = weekday === 0 || weekday === 6;
        const warm = summer(start);
        const drive = driveOn(date);
        const laidUp = !away && date >= sprained && date < healed;

        let kind: DayKind;
        if (colds.has(date)) kind = 'sick';
        else if (away) kind = away.purpose === 'work' && !weekend ? 'work' : 'holiday';
        else if (weekend) kind = 'weekend';
        else if (date >= moved && date < hired) kind = 'off';
        else if (laidUp) kind = 'remote';
        else if (phase === 'B' && (weekday === 1 || weekday === 5)) kind = 'remote';
        else kind = 'work';

        // The plans, more of them when it is warm and the month feels like it.
        const outings: Outing[] = [];
        let late = false;
        if (laidUp || away) {
            // Nobody goes anywhere on that foot, and a trip makes its own plans.
        } else if (kind === 'work' || kind === 'remote' || kind === 'off') {
            const evening = weekday === 4 || weekday === 5 ? 0.35 : 0.12;
            if (random.bool(evening + 0.22 * warm)) {
                const plan = random.pick<Outing>(['bar', 'bar', 'friends', 'cinema']);
                outings.push(plan);
                late = plan === 'bar' && random.bool(0.45);
            } else if (moods.bool(warm * (0.1 + 0.7 * drive) * (date < runningFrom ? 1 : 0.35))) {
                // A long evening, and nothing better to do than walk it; less
                // often once the runs have taken its place.
                outings.push('walk');
            }
            if (kind === 'off' && random.bool(0.85)) {
                outings.unshift(random.pick<Outing>(['museum', 'park', 'hike']));
            }
        } else if (kind === 'weekend') {
            if (weekday === 6 && random.bool(0.55)) outings.push('market');
            if (random.bool((0.03 + 0.25 * warm) * (0.3 + 1.2 * drive))) outings.push('hike');
            else {
                const choice = random.weightedIndex([
                    0.25,
                    0.18,
                    0.1 + 0.4 * warm,
                    0.08,
                    0.9 - 0.5 * warm - 0.4 * drive,
                ]);
                const afternoon = (['friends', 'museum', 'park', 'cinema', null] as const)[choice];
                if (afternoon) outings.push(afternoon);
            }
            if (weekday === 6 && random.bool(0.35)) {
                outings.push('bar');
                late = random.bool(0.65);
            }
        }

        // Tuesday and Thursday short, Sunday long: now and then at first, every
        // week and a Saturday more as the race comes, and hardly at all after it.
        let run: LifeDay['run'] = 'none';
        const running = date >= runningFrom;
        const training = date > race ? 0 : daysBetween(runningFrom, date) / trainingDays;
        if (date === race) run = 'race';
        else if (running && kind !== 'sick' && !away) {
            if (weekday === 0 && !outings.includes('hike') && random.bool(0.25 + 0.75 * training)) {
                run = 'long';
            } else if ((weekday === 2 || weekday === 4) && random.bool(0.4 + 0.55 * training)) {
                run = 'short';
            } else if (weekday === 6 && training > 0.5 && moods.bool(0.7)) run = 'short';
        }
        if (run !== 'none') runs += 1;

        days.push({
            start,
            date,
            weekday,
            kind,
            phase,
            trip: away,
            outings,
            late,
            // By bike in the warm months, and more often from the second flat.
            bike: random.bool((phase === 'A' ? 0.15 : 0.3) + 0.4 * warm),
            run,
            // A hundred runs in, the habit has done most of what it will do.
            fitness: 1 - Math.exp(-runs / 60),
            laidUp,
            watchless: date >= watchLost && date < watchFound,
            untracked: untracked.has(date),
        });
    }

    return days;
}
