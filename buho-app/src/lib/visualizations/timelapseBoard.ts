/**
 * The maths behind the timelapse's dashboard: what its charts lay out and ease
 * towards, apart from the components that paint it.
 *
 * Pure (no DB, no DOM).
 */
import type { DayTallies } from '#lib/calendar/tally.ts';
import { DAY_MS } from '#lib/utils/dates.ts';
import type { MapBounds } from './locationMapData';

/** One moment of the film, handed to every chart at once. */
export interface Frame {
    /** The playhead, in days since the history's first one. */
    index: number;
    /**
     * Milliseconds of film since the last frame, for what eases towards its
     * figure. Infinite to be there at once.
     */
    dt: number;
}

/** `current`, moved towards `target` by what `dt` allows: two thirds of the way in `tau`. */
export function ease(current: number, target: number, dt: number, tau: number): number {
    return target + (current - target) * Math.exp(-dt / tau);
}

// ---------------------------------------------------------------------------
// The map
// ---------------------------------------------------------------------------

/** Where the reader was, in order: at most one place every few minutes. */
export interface PathRows {
    /** Days since 1970, the time of day as a fraction. */
    time: ArrayLike<number>;
    lon: ArrayLike<number>;
    lat: ArrayLike<number>;
}

/** The legs between those places, as deck.gl takes them. */
export interface Path {
    count: number;
    /** `[lon, lat]` of each leg's start and end. */
    from: Float32Array;
    to: Float32Array;
    /** When each leg ends, in days since the history's first one. */
    ends: Float64Array;
    /** The box round everywhere been by the end of each leg: west, south, east, north. */
    reach: Float32Array;
}

/** Two places this close are the same one: a phone on a table wanders that far. */
const SAME_PLACE_M = 80;
/** Past a day without a position, nothing says how the reader got to the next. */
const LOST_DAYS = 1;
const METERS_PER_DEGREE = 111_320;

export function buildPath(rows: PathRows, firstMs: number): Path {
    const first = firstMs / DAY_MS;
    const n = rows.time.length;
    const from = new Float32Array(n * 2);
    const to = new Float32Array(n * 2);
    const ends = new Float64Array(n);
    let count = 0;
    let kept = -1;
    for (let i = 0; i < n; i++) {
        if (kept >= 0) {
            const dLat = (rows.lat[i] - rows.lat[kept]) * METERS_PER_DEGREE;
            const dLon =
                (rows.lon[i] - rows.lon[kept]) *
                METERS_PER_DEGREE *
                Math.cos((rows.lat[i] * Math.PI) / 180);
            const lost = rows.time[i] - rows.time[kept] > LOST_DAYS;
            if (!lost && Math.hypot(dLat, dLon) < SAME_PLACE_M) continue;
            if (!lost) {
                from[count * 2] = rows.lon[kept];
                from[count * 2 + 1] = rows.lat[kept];
                to[count * 2] = rows.lon[i];
                to[count * 2 + 1] = rows.lat[i];
                ends[count] = rows.time[i] - first;
                count++;
            }
        }
        kept = i;
    }
    const reach = new Float32Array(count * 4);
    let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let leg = 0; leg < count; leg++) {
        for (const places of [from, to]) {
            west = Math.min(west, places[leg * 2]);
            east = Math.max(east, places[leg * 2]);
            south = Math.min(south, places[leg * 2 + 1]);
            north = Math.max(north, places[leg * 2 + 1]);
        }
        reach.set([west, south, east, north], leg * 4);
    }
    return {
        count,
        from: from.slice(0, count * 2),
        to: to.slice(0, count * 2),
        ends: ends.slice(0, count),
        reach,
    };
}

/** The box round everywhere been over the first `legs` legs. */
export function reachBy({ reach, count }: Path, legs: number): MapBounds | null {
    if (count === 0) return null;
    // Before the first leg, the view waits where it will start.
    const at = Math.max(0, legs - 1) * 4;
    return [
        [reach[at], reach[at + 1]],
        [reach[at + 2], reach[at + 3]],
    ];
}

/** How many of `ends` have come by `time`: the first legs of the path. */
export function legsBy(ends: Float64Array, time: number): number {
    let low = 0;
    let high = ends.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (ends[middle] <= time) low = middle + 1;
        else high = middle;
    }
    return low;
}

/** The box round `[lon, lat]` pairs `start` to `end`, leaving out the outermost `trim` on each side. */
export function boundsOf(
    places: Float32Array,
    start: number,
    end: number,
    trim: number
): MapBounds | null {
    if (end <= start) return null;
    // A stride keeps the sort short however long the history is.
    const stride = Math.max(1, Math.ceil((end - start) / 20_000));
    const lons: number[] = [];
    const lats: number[] = [];
    for (let i = start; i < end; i += stride) {
        lons.push(places[i * 2]);
        lats.push(places[i * 2 + 1]);
    }
    lons.sort((a, b) => a - b);
    lats.sort((a, b) => a - b);
    const at = (sorted: number[], share: number) => sorted[Math.round(share * (sorted.length - 1))];
    return [
        [at(lons, trim), at(lats, trim)],
        [at(lons, 1 - trim), at(lats, 1 - trim)],
    ];
}

// ---------------------------------------------------------------------------
// The cities
// ---------------------------------------------------------------------------

export interface CityMoves {
    /** The cities that get a row of their own, in the order they were first woken up in. */
    labels: string[];
    /** Nights in each, `labels.length` being everywhere else. */
    nights: DayTallies;
    /** The moves from one to another, numbered as `pairs`. */
    moves: DayTallies;
    pairs: [number, number][];
}

/**
 * The cities woken up in and the moves between them: from one morning's city to
 * the next one's. Only the `keep` cities with the most nights get a name; a move
 * between two of the others is not drawn, as they share a row.
 */
export function cityMoves(cities: DayTallies, keep: number): CityMoves {
    const totals = new Float64Array(cities.labels.length);
    const seen: number[] = [];
    for (let i = 0; i < cities.day.length; i++) {
        const city = cities.name[i];
        if (totals[city] === 0) seen.push(city);
        totals[city] += cities.value[i];
    }
    const kept = new Set([...seen].sort((a, b) => totals[b] - totals[a]).slice(0, keep));
    const rows = seen.filter((city) => kept.has(city));
    const rowOf = new Map(rows.map((city, row) => [city, row]));

    const nights = { day: cities.day, name: [] as number[], value: cities.value, labels: [] };
    const moves = { day: [] as number[], name: [] as number[], value: [] as number[] };
    const pairs: [number, number][] = [];
    const pairOf = new Map<string, number>();
    for (let i = 0; i < cities.day.length; i++) {
        const row = rowOf.get(cities.name[i]) ?? rows.length;
        nights.name.push(row);
        if (i === 0 || cities.day[i] - cities.day[i - 1] > 1) continue;
        const from = nights.name[i - 1];
        if (from === row) continue;
        const key = `${from}>${row}`;
        if (!pairOf.has(key)) {
            pairOf.set(key, pairs.length);
            pairs.push([from, row]);
        }
        moves.day.push(cities.day[i]);
        moves.name.push(pairOf.get(key)!);
        moves.value.push(1);
    }
    return {
        labels: rows.map((city) => cities.labels[city]),
        nights,
        moves: { ...moves, labels: [] },
        pairs,
    };
}

// ---------------------------------------------------------------------------
// The spiral
// ---------------------------------------------------------------------------

export interface SpiralGeometry {
    cx: number;
    cy: number;
    /** Radius the history starts at. */
    inner: number;
    /** What a year adds to it. */
    pitch: number;
}

/** A spiral of `count` days in a box: a turn a year, and room for the last day's bar. */
export function spiralGeometry(
    first: string,
    count: number,
    width: number,
    height: number,
    [marginX, marginY]: [number, number]
): SpiralGeometry {
    const outer = Math.max(10, Math.min(width / 2 - marginX, height / 2 - marginY));
    const inner = outer * 0.24;
    const turns = turnOf(first, count - 1) - turnOf(first, 0);
    return { cx: width / 2, cy: height / 2, inner, pitch: (outer - inner) / (turns + 1) };
}

/** Where a day stands on the spiral, in turns: the years, and the share of its own gone by. */
function turnOf(first: string, index: number): number {
    const at = Date.parse(`${first}T00:00:00Z`) + index * DAY_MS;
    const year = new Date(at).getUTCFullYear();
    const start = Date.UTC(year, 0, 1);
    const share = (at - start) / (Date.UTC(year + 1, 0, 1) - start);
    return year - Number(first.slice(0, 4)) + share;
}

/** A day's angle (clockwise from the top, where every year starts) and radius. */
export function spiralAt(
    g: SpiralGeometry,
    first: string,
    index: number
): { angle: number; radius: number } {
    const turn = turnOf(first, index);
    return {
        angle: (turn % 1) * 2 * Math.PI - Math.PI / 2,
        radius: g.inner + (turn - turnOf(first, 0)) * g.pitch,
    };
}

/** The day of the spiral under a point, or null off it. */
export function spiralDay(
    g: SpiralGeometry,
    first: string,
    count: number,
    x: number,
    y: number
): number | null {
    const radius = Math.hypot(x - g.cx, y - g.cy);
    const angle = Math.atan2(y - g.cy, x - g.cx) + Math.PI / 2;
    const share = (angle / (2 * Math.PI) + 1) % 1;
    const start = turnOf(first, 0);
    // The turn whose bars cover this radius: they stand outwards from it.
    const year = Math.floor((radius - g.inner) / g.pitch + start - share);
    const firstYear = Number(first.slice(0, 4));
    const yearStart = Date.UTC(firstYear + year, 0, 1);
    const yearDays = (Date.UTC(firstYear + year + 1, 0, 1) - yearStart) / DAY_MS;
    const index =
        Math.floor(share * yearDays) + (yearStart - Date.parse(`${first}T00:00:00Z`)) / DAY_MS;
    return index >= 0 && index < count ? Math.round(index) : null;
}

// ---------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------

export interface WordBox {
    width: number;
    height: number;
}

/**
 * Where each word goes in a box, its centre: each as near the middle as the
 * ones before leave room for. Null for a word that no longer fits. The places
 * hold for the whole film, so a word is always found where it was.
 */
export function placeWords(
    words: WordBox[],
    width: number,
    height: number
): ({ x: number; y: number } | null)[] {
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    // The search winds out as an ellipse of the box's own shape.
    const reach = Math.hypot(width, height) / 2;
    const [sx, sy] = [width / (width + height), height / (width + height)];
    return words.map(({ width: w, height: h }) => {
        for (let r = 0, a = 0; r <= reach; a += 0.35, r = a * 2.2) {
            const x = width / 2 + r * 2 * sx * Math.cos(a);
            const y = height / 2 + r * 2 * sy * Math.sin(a);
            if (x - w / 2 < 0 || x + w / 2 > width || y - h / 2 < 0 || y + h / 2 > height) continue;
            const free = placed.every(
                (p) => Math.abs(p.x - x) * 2 >= p.w + w || Math.abs(p.y - y) * 2 >= p.h + h
            );
            if (!free) continue;
            placed.push({ x, y, w, h });
            return { x, y };
        }
        return null;
    });
}

// ---------------------------------------------------------------------------
// The orbit
// ---------------------------------------------------------------------------

/** A conversation on the orbit: where it is, and how big. */
export interface Bubble {
    x: number;
    y: number;
    r: number;
}

/** Between two bubbles, in pixels. */
const BUBBLE_GAP = 2;

/** Push apart the bubbles that overlap, each by its share, a few times over. */
export function separate(bubbles: Bubble[], rounds = 3) {
    for (let round = 0; round < rounds; round++) {
        for (let i = 0; i < bubbles.length; i++) {
            const a = bubbles[i];
            for (let j = i + 1; j < bubbles.length; j++) {
                const b = bubbles[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const far = Math.hypot(dx, dy) || 0.01;
                const over = a.r + b.r + BUBBLE_GAP - far;
                if (over <= 0) continue;
                // The smaller one gives way.
                const share = (b.r * b.r) / (a.r * a.r + b.r * b.r || 1);
                const ux = dx / far;
                const uy = dy / far;
                a.x -= ux * over * share;
                a.y -= uy * over * share;
                b.x += ux * over * (1 - share);
                b.y += uy * over * (1 - share);
            }
        }
    }
}
