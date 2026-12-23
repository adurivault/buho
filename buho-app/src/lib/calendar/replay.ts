/**
 * The calendar's replay: every day there is on one 24-hour clock, as the day
 * race plays them, with what else happened on each day marked where it
 * happened — a message sent or received, a track started, a Google activity —
 * and which of the days are asleep.
 *
 * Messages, plays and activity carry no coordinates. Each one is placed where
 * its own day's track was at that minute, and stays there: the mark is left on
 * the spot, it does not follow the dot. An event on a day with no track has
 * nowhere to go and is left out.
 *
 * Days run 04:00 to 04:00, like the day race's (see `daysDataset`), so the
 * clock starts at a quiet hour and a night out stays with its evening.
 *
 * Pure (no DB, no DOM): `ReplayMap.svelte` drives the samplers below into
 * deck.gl buffers.
 */
import type { ModuleId } from '#lib/data/modules.ts';
import { anchorMs, logicalDay } from '#lib/data/geo/daysDataset.ts';
import type { Night } from './nights';
import { dayMs } from '#lib/utils/dates.ts';
import { DAY_MINUTES, samplePos, type DayTrack } from '#lib/visualizations/dayRaceData.ts';

/**
 * What an event is, as the mark it draws. A Google activity is told apart by
 * service — a search, a YouTube video, a Maps look-up — and `activity` is
 * every other service.
 */
export const REPLAY_KIND = {
    sent: 0,
    received: 1,
    play: 2,
    activity: 3,
    search: 4,
    youtube: 5,
    maps: 6,
} as const;
export type ReplayKind = (typeof REPLAY_KIND)[keyof typeof REPLAY_KIND];

/** The modules the replay takes events from, in the order its controls list them. */
export const REPLAY_LAYERS = [
    'messages',
    'listening',
    'activity',
] as const satisfies readonly ModuleId[];
export type ReplayLayer = (typeof REPLAY_LAYERS)[number];

/** Which layer each kind belongs to, indexed by kind. */
export const KIND_LAYER: readonly ReplayLayer[] = [
    'messages',
    'messages',
    'listening',
    'activity',
    'activity',
    'activity',
    'activity',
];

/** Minutes in one bar of the density strip. */
export const QUARTER_MINUTES = 15;
export const REPLAY_QUARTERS = DAY_MINUTES / QUARTER_MINUTES;

/** The events as `getReplayEvents` reads them. */
export interface ReplayEventRows {
    numRows: number;
    /** Wall-clock instant, epoch ms (stored timestamps are naive-as-UTC). */
    ms: ArrayLike<number | bigint>;
    kind: ArrayLike<number>;
}

/** Every placed event, in clock order across all days. */
export interface ReplayEvents {
    count: number;
    /** Clock minutes since 04:00, ascending. */
    minute: Float32Array;
    /** Where the event's day was at that minute. */
    lon: Float32Array;
    lat: Float32Array;
    kind: Uint8Array;
}

/** When each day was asleep: a row for each piece of a night, which 04:00 cuts in two. */
export interface ReplaySleep {
    /** The day, as an index into the tracks. */
    track: Uint32Array;
    /** From and to, in clock minutes since 04:00. */
    from: Float32Array;
    to: Float32Array;
    /** The days with any sleep recorded. */
    days: number;
    /** The share of those days asleep at the middle of each quarter-hour. */
    quarters: Float32Array;
}

export interface ReplayDataset {
    /** Null without a night on any of the days. */
    sleep: ReplaySleep | null;
    events: ReplayEvents;
    /** Each layer's event minutes, ascending: what the counters count. */
    minutes: Record<ReplayLayer, Float32Array>;
    /** Events per quarter-hour of the clock, per layer. */
    quarters: Record<ReplayLayer, Uint32Array>;
}

const isKind = (kind: number): kind is ReplayKind =>
    Number.isInteger(kind) && kind >= 0 && kind < KIND_LAYER.length;

/** Which day's track an instant falls on, and when on its clock. */
export interface TrackSpot {
    /** Index into the tracks. */
    track: number;
    /** Clock minutes since the day's 04:00. */
    minute: number;
}

/**
 * The rule every event placed on the days follows (the replay's marks, the
 * music map's dots): an instant belongs to the track of its 04:00-to-04:00 day,
 * at its minute on that day's clock. The returned function writes the spot into
 * `at` and says whether there is one: an instant on a day with no track has none.
 */
export function trackLocator(tracks: DayTrack[]): (ms: number, at: TrackSpot) => boolean {
    const trackOf = new Map<string, number>();
    const anchors = new Float64Array(tracks.length);
    tracks.forEach((track, i) => {
        trackOf.set(track.day, i);
        anchors[i] = anchorMs(track.day);
    });
    return (ms, at) => {
        const track = trackOf.get(logicalDay(ms));
        if (track === undefined) return false;
        const minute = (ms - anchors[track]) / 60000;
        if (!(minute >= 0 && minute < DAY_MINUTES)) return false;
        at.track = track;
        at.minute = minute;
        return true;
    };
}

/** Lay the nights on the days they ran through, each cut at 04:00. */
export function buildSleep(tracks: DayTrack[], nights: Night[]): ReplaySleep | null {
    const trackOf = new Map(tracks.map((track, i) => [track.day, i]));
    const track: number[] = [];
    const from: number[] = [];
    const to: number[] = [];
    for (const night of nights) {
        // A time in bed is not a time asleep.
        if (night.slept <= 0) continue;
        const midnight = dayMs(night.date);
        const end = midnight + night.end * 60_000;
        for (let at = midnight + night.start * 60_000; at < end;) {
            const day = logicalDay(at);
            const anchor = anchorMs(day);
            const until = Math.min(end, anchor + DAY_MINUTES * 60_000);
            const index = trackOf.get(day);
            if (index !== undefined) {
                track.push(index);
                from.push((at - anchor) / 60_000);
                to.push((until - anchor) / 60_000);
            }
            at = until;
        }
    }
    if (track.length === 0) return null;
    const sleep: ReplaySleep = {
        track: Uint32Array.from(track),
        from: Float32Array.from(from),
        to: Float32Array.from(to),
        days: new Set(track).size,
        quarters: new Float32Array(REPLAY_QUARTERS),
    };
    const asleep = new Uint8Array(tracks.length);
    for (let q = 0; q < REPLAY_QUARTERS; q++) {
        sleep.quarters[q] = sampleAsleep(sleep, (q + 0.5) * QUARTER_MINUTES, asleep) / sleep.days;
    }
    return sleep;
}

/** Which days are asleep at `minute`, as 0s and 1s written into `out`; returns how many. */
export function sampleAsleep(sleep: ReplaySleep, minute: number, out: Uint8Array): number {
    out.fill(0);
    let count = 0;
    const { track, from, to } = sleep;
    for (let i = 0; i < track.length; i++) {
        if (minute < from[i] || minute >= to[i] || out[track[i]]) continue;
        out[track[i]] = 1;
        count++;
    }
    return count;
}

/**
 * Place every event on its day's track, and every night on its days.
 *
 * @param tracks the days the replay plays, as `buildDayRaceDataset` builds them.
 */
export function buildReplay(
    tracks: DayTrack[],
    rows: ReplayEventRows,
    nights: Night[] = []
): ReplayDataset {
    const locate = trackLocator(tracks);
    const spot: TrackSpot = { track: 0, minute: 0 };

    const n = rows.numRows;
    const minuteOf = new Float32Array(n);
    const trackIndex = new Int32Array(n);
    const kept: number[] = [];

    for (let i = 0; i < n; i++) {
        const kind = Number(rows.kind[i]);
        if (!isKind(kind)) continue;
        if (!locate(Number(rows.ms[i]), spot)) continue;

        minuteOf[i] = spot.minute;
        trackIndex[i] = spot.track;
        kept.push(i);
    }

    // Stable, so events of the same minute keep the order they were read in.
    kept.sort((a, b) => minuteOf[a] - minuteOf[b]);

    const count = kept.length;
    const events: ReplayEvents = {
        count,
        minute: new Float32Array(count),
        lon: new Float32Array(count),
        lat: new Float32Array(count),
        kind: new Uint8Array(count),
    };
    const perLayer: Record<ReplayLayer, number[]> = { messages: [], listening: [], activity: [] };
    const quarters: Record<ReplayLayer, Uint32Array> = {
        messages: new Uint32Array(REPLAY_QUARTERS),
        listening: new Uint32Array(REPLAY_QUARTERS),
        activity: new Uint32Array(REPLAY_QUARTERS),
    };
    const at: [number, number] = [0, 0];
    for (let j = 0; j < count; j++) {
        const i = kept[j];
        const minute = minuteOf[i];
        const kind = Number(rows.kind[i]) as ReplayKind;
        samplePos(tracks[trackIndex[i]], minute, at);
        events.minute[j] = minute;
        events.lon[j] = at[0];
        events.lat[j] = at[1];
        events.kind[j] = kind;
        const layer = KIND_LAYER[kind];
        perLayer[layer].push(minute);
        quarters[layer][Math.min(REPLAY_QUARTERS - 1, Math.floor(minute / QUARTER_MINUTES))]++;
    }

    return {
        sleep: buildSleep(tracks, nights),
        events,
        minutes: {
            messages: Float32Array.from(perLayer.messages),
            listening: Float32Array.from(perLayer.listening),
            activity: Float32Array.from(perLayer.activity),
        },
        quarters,
    };
}

/** First index whose value is past `t`: how many of the ascending `values` are at or before it. */
export function countUpTo(values: Float32Array, t: number): number {
    let lo = 0;
    let hi = values.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (values[mid] <= t) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

/** [lo, hi): the indices of the ascending `minutes` with `from < minute <= to`. */
export function eventWindow(minutes: Float32Array, from: number, to: number): [number, number] {
    return [countUpTo(minutes, from), countUpTo(minutes, to)];
}

// ---------------------------------------------------------------------------
// Speed
// ---------------------------------------------------------------------------

/**
 * The replay's speeds, as the seconds of clock one real second plays: from
 * real time up to four hours a second (a day in six seconds). Spaced roughly
 * evenly on a log scale, so each notch of the control feels like one step.
 */
export const REPLAY_SPEEDS = [1, 10, 60, 300, 900, 1800, 3600, 7200, 14_400] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

/** A day in 24 seconds: quick enough to see a day's shape, slow enough to follow a dot. */
export const DEFAULT_SPEED: ReplaySpeed = 3600;

/** Clock minutes one real millisecond plays at `speed`. */
export function minutesPerMs(speed: number): number {
    return speed / 60_000;
}

/**
 * `speed` as the export's multiplier, whose 1× is the day race's pace (a day
 * in 90 seconds): the export plays a whole day at any speed, its length and
 * frame rate reckoned from that multiplier.
 */
export function exportMultiplier(speed: number): number {
    return speed / ((DAY_MINUTES * 60) / 90);
}

const SPEED_UNITS = [
    { size: 3600, short: 'h', long: 'hour' },
    { size: 60, short: 'min', long: 'minute' },
    { size: 1, short: 's', long: 'second' },
] as const;

/** The largest unit that counts `speed` in whole numbers. */
function speedUnit(speed: number) {
    return (
        SPEED_UNITS.find((unit) => speed >= unit.size && speed % unit.size === 0) ?? SPEED_UNITS[2]
    );
}

/** `speed` as the control shows it: "Real time", "10 s/s", "1 h/s". */
export function speedLabel(speed: number): string {
    if (speed === 1) return 'Real time';
    const unit = speedUnit(speed);
    return `${(speed / unit.size).toLocaleString()} ${unit.short}/s`;
}

/** `speed` read out: "Real time", "10 seconds per second", "1 hour per second". */
export function speedDescription(speed: number): string {
    if (speed === 1) return 'Real time';
    const unit = speedUnit(speed);
    const count = speed / unit.size;
    return `${count.toLocaleString()} ${unit.long}${count === 1 ? '' : 's'} per second`;
}

// ---------------------------------------------------------------------------
// Marks
// ---------------------------------------------------------------------------

/**
 * How long an event's mark stays on screen, in real time. Not in clock
 * minutes: the marks have to stay readable at every speed, so at 4× one
 * lingers over four times as much of the day as at 1×.
 */
export const MARK_MS = 1600;
/**
 * ...up to two hours of the clock. Past that (8× and up) the marks get
 * shorter instead: over every day there is, a mark lingering over six hours
 * leaves tens of thousands on screen at once, more than a frame can draw.
 */
export const MARK_MAX_MINUTES = 120;

/** How many clock minutes a mark lasts, at `minutesPerMs` of clock per millisecond. */
export function markLife(minutesPerMs: number): number {
    return Math.min(MARK_MS * minutesPerMs, MARK_MAX_MINUTES);
}

const clamp01 = (age: number) => Math.min(1, Math.max(0, age));
const easeOut = (a: number) => 1 - (1 - a) ** 3;

/** A message's bubble: width over height, tail included. */
export const BUBBLE_ASPECT = 1.4;
// The marks are small next to the dots; their gaps from the spot only keep them
// clear of a dot sitting on it (2.5 px).

/** How big every mark is drawn, against the sizes below: one knob for them all. */
const MARK_SCALE = 1.2;

/** Height of a bubble as it leaves or lands, and at the other end, in pixels. */
export const BUBBLE_MIN_PX = 3.5 * MARK_SCALE;
export const BUBBLE_MAX_PX = 5.5 * MARK_SCALE;
/** How far a bubble travels, and how close to the spot its near edge comes, in pixels. */
const BUBBLE_TRAVEL_PX = 7 * MARK_SCALE;
const BUBBLE_GAP_PX = 3;

export interface Bubble {
    /** Pixels from the spot to the bubble's centre: x to the right, y down. */
    dx: number;
    dy: number;
    /** Height, pixels. */
    size: number;
    /** 0 → 1. */
    alpha: number;
}

/**
 * The bubble a message draws `age` into its life (0 when it happens, 1 when
 * its mark is gone), placed as in a chat: a message sent leaves to the right
 * of the spot, growing as it goes; one received comes in from the left,
 * shrinking as it lands, brightest on arrival.
 */
export function bubbleAt(sent: boolean, age: number): Bubble {
    const a = clamp01(age);
    const travel = sent ? easeOut(a) : 1 - easeOut(a);
    const size = sent
        ? BUBBLE_MIN_PX + (BUBBLE_MAX_PX - BUBBLE_MIN_PX) * a
        : BUBBLE_MAX_PX - (BUBBLE_MAX_PX - BUBBLE_MIN_PX) * a;
    const reach = BUBBLE_GAP_PX + BUBBLE_TRAVEL_PX * travel + (size * BUBBLE_ASPECT) / 2;
    return {
        dx: sent ? reach : -reach,
        dy: -size / 2,
        size,
        alpha: sent ? 1 - a : a < 0.7 ? a / 0.7 : (1 - a) / 0.3,
    };
}

/** Height of a pictogram (a track's note, a Google service's) once it has popped up, in pixels. */
export const ICON_PX = 5.5 * MARK_SCALE;

/** How far a pictogram or a spark drifts away from the spot over its life, in pixels. */
export const DRIFT_PX = 4 * MARK_SCALE;

/**
 * A pictogram — a track's note, a Google service's sign — pops up beside the
 * spot at `angle` (see `markAngle`), clear of the dots piled on it, drifts a
 * little further out and fades. It stays upright, to stay readable. Offsets
 * as in `Bubble`.
 */
export function iconAt(
    age: number,
    angle: number
): { dx: number; dy: number; size: number; alpha: number } {
    const a = clamp01(age);
    const size = ICON_PX * (0.6 + 0.4 * easeOut(Math.min(1, a * 4)));
    const reach = 2.5 + size * 0.6 + DRIFT_PX * easeOut(a);
    return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach, size, alpha: 1 - a };
}

/**
 * The direction a mark leaves the spot in (a pictogram, a spark),
 * radians: a different one for each event, spread evenly round the circle (the
 * golden-angle sequence), and the same one every time the event plays.
 */
export function markAngle(index: number): number {
    const turn = (index * 0.6180339887498949) % 1;
    return turn * 2 * Math.PI;
}

/**
 * A Google activity of any other service: a spark, four short strokes on the
 * diagonals, flying out and fading while its centre drifts away from the spot
 * at `angle`. `dx` / `dy` as in `Bubble`.
 */
export function sparkAt(
    age: number,
    angle: number
): { dx: number; dy: number; inner: number; outer: number; alpha: number } {
    const a = clamp01(age);
    const inner = 2.5 + 1.5 * MARK_SCALE * a;
    const drift = DRIFT_PX * easeOut(a);
    return {
        dx: Math.cos(angle) * drift,
        dy: Math.sin(angle) * drift,
        inner,
        outer: inner + 1.5 * MARK_SCALE,
        alpha: 1 - a,
    };
}

/** Strokes in one spark. */
export const SPARK_STROKES = 4;

/**
 * Write a spark's four strokes into `src` / `dst` (2 floats per point), from
 * stroke `slot` on, centred `offsetX` / `offsetY` pixels from the spot (y
 * down). `inner` / `outer` are in pixels; `degreesPerPixel` is the longitude
 * one screen pixel spans at the map's zoom, which Web Mercator shrinks by
 * cos(lat) going north-south.
 */
export function writeSpark(
    lon: number,
    lat: number,
    offsetX: number,
    offsetY: number,
    inner: number,
    outer: number,
    degreesPerPixel: number,
    src: Float32Array,
    dst: Float32Array,
    slot: number
): void {
    const perY = degreesPerPixel * Math.cos((lat * Math.PI) / 180);
    const cx = lon + offsetX * degreesPerPixel;
    const cy = lat - offsetY * perY;
    const dx = degreesPerPixel * Math.SQRT1_2;
    const dy = perY * Math.SQRT1_2;
    for (let q = 0; q < SPARK_STROKES; q++) {
        const sx = q === 0 || q === 3 ? 1 : -1;
        const sy = q < 2 ? 1 : -1;
        const o = (slot + q) * 2;
        src[o] = cx + sx * dx * inner;
        src[o + 1] = cy + sy * dy * inner;
        dst[o] = cx + sx * dx * outer;
        dst[o + 1] = cy + sy * dy * outer;
    }
}

/** The longitude one pixel spans at MapLibre zoom `zoom` (512-pixel tiles). */
export function degreesPerPixel(zoom: number): number {
    return 360 / (512 * 2 ** zoom);
}
