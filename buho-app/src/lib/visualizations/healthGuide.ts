import type { DayCurve } from '#lib/components/guide/DayCurves.svelte';
import type { DayReading, HealthDay } from '#lib/data/queries/healthGuideQueries.ts';
import { HEALTH_METRICS } from '#lib/types/health.ts';
import type { RecordLine } from './jsonListing';

/**
 * What the health guide works out before drawing, as plain functions over
 * plain rows, so each figure its prose quotes can be tested.
 */

/** A decoded reading as a line: its time, the field the FIT profile names it by, its value. */
const fitLine = (time: string, field: string, value: string) =>
    `${time}  ${field.padEnd(18)}  ${value}`;

/**
 * A few minutes of a monitoring file, decoded, one reading a line. Invented,
 * but in the watch's own shapes, the negative stress score included. The file
 * is binary, so the lines print no JSON punctuation it does not have.
 */
export const monitoringListing: RecordLine[] = [
    { value: fitLine('08:14', 'heart_rate', '61'), tone: 'plain', note: 'Beats a minute' },
    {
        value: fitLine('08:15', 'stress_level_value', '31'),
        tone: 'plain',
        note: 'The stress score, 0 to 100',
    },
    {
        value: fitLine('08:16', 'respiration_rate', '14.5'),
        tone: 'plain',
        note: 'Breaths a minute',
    },
    {
        value: fitLine('08:18', 'stress_level_value', '-2'),
        tone: 'plain',
        note: 'Negative: no score',
    },
];

/** How long the window of readings the first figure shows lasts, in minutes. */
export const RHYTHM_MINUTES = 30;

export interface RhythmReading {
    /** Minutes after midnight. */
    minute: number;
    value: number;
}

export interface RhythmRow {
    id: string;
    label: string;
    /** Each reading in the window, in order. */
    readings: RhythmReading[];
}

/** Each signal's readings that fall in the window, in the order the metrics are read. */
export function rhythmRows(
    readings: DayReading[],
    start: number,
    length = RHYTHM_MINUTES
): RhythmRow[] {
    return HEALTH_METRICS.map((metric) => ({
        id: metric.id,
        label: metric.label,
        readings: readings
            .filter(
                (reading) =>
                    reading.metric === metric.id &&
                    reading.minute >= start &&
                    reading.minute < start + length
            )
            .map(({ minute, value }) => ({ minute, value })),
    }));
}

/**
 * Which readings of a row get their value written above their dot: each one
 * at least `room` pixels from the last one written, so no two values touch.
 */
export function labelledReadings(xs: number[], room: number): Set<number> {
    const shown = new Set<number>();
    let last = -Infinity;
    xs.forEach((x, index) => {
        if (x - last < room) return;
        shown.add(index);
        last = x;
    });
    return shown;
}

/**
 * Where the window opens: on the five minutes before a reading, the half hour
 * that holds the most signals, then the most readings, so each row has ticks
 * to compare. On a tie, the first from 8:00 on.
 */
export function rhythmStart(readings: DayReading[], length = RHYTHM_MINUTES): number {
    const morning = 8 * 60;
    if (readings.length === 0) return morning;
    const opens = [...new Set(readings.map((reading) => Math.floor(reading.minute / 5) * 5))]
        .map((minute) => Math.min(minute, 1440 - length))
        .sort((a, b) => (a >= morning === b >= morning ? a - b : a >= morning ? -1 : 1));
    let best = opens[0];
    let bestScore = -1;
    for (const start of opens) {
        const inside = readings.filter(
            (reading) => reading.minute >= start && reading.minute < start + length
        );
        const present = new Set(inside.map((reading) => reading.metric)).size;
        const score = present * 100_000 + inside.length;
        if (score > bestScore) {
            bestScore = score;
            best = start;
        }
    }
    return best;
}

/** The invented half hour's values, signal by signal, one per reading. */
const EXAMPLE_VALUES: Record<string, number[]> = {
    heart_rate: [62, 61, 63, 64, 62, 60, 61, 63, 66, 65, 63, 62, 61, 62, 64],
    respiration: [14.5, 14.2, 14.8, 15.1, 14.6, 14.3, 14.4, 14.9],
    stress: [31, 28, 26, 30, 34, 29, 25, 27, 32, 30],
};

/** An invented half hour from 8:00: a heart rate every 2 minutes, stress every 3, breathing every 4. */
export const EXAMPLE_RHYTHM: RhythmRow[] = HEALTH_METRICS.map((metric) => {
    const every = metric.id === 'heart_rate' ? 2 : metric.id === 'stress' ? 3 : 4;
    return {
        id: metric.id,
        label: metric.label,
        readings: EXAMPLE_VALUES[metric.id].map((value, i) => ({ minute: 480 + i * every, value })),
    };
});

/** The example's rhythm in words, signal by signal. */
export const EXAMPLE_EVERY: Record<string, string> = {
    heart_rate: 'every 2 minutes',
    stress: 'every 3 minutes',
    respiration: 'every 4 minutes',
};

/**
 * The time between heartbeats, in milliseconds, for the figure that explains
 * the stress score: varied at rest, even and shorter under stress. Invented to
 * show the principle; the export has no beat-to-beat times.
 */
export const HEARTBEATS = {
    rest: [780, 940, 810, 1020, 760, 990, 850, 1050, 800],
    stress: [690, 700, 694, 706, 690, 702, 697, 703, 694],
};

/** One signal's readings that day, averaged per slot: the colours of the day's strip. */
export function slotAverages(
    readings: DayReading[],
    metric: string,
    slotMinutes = 5
): Array<{ slot: number; value: number }> {
    const sums = new Map<number, { total: number; count: number }>();
    for (const reading of readings) {
        if (reading.metric !== metric) continue;
        const slot = Math.floor(reading.minute / slotMinutes);
        const sum = sums.get(slot) ?? { total: 0, count: 0 };
        sum.total += reading.value;
        sum.count += 1;
        sums.set(slot, sum);
    }
    return [...sums.entries()]
        .sort(([a], [b]) => a - b)
        .map(([slot, sum]) => ({ slot, value: sum.total / sum.count }));
}

const metricOf = (id: string) => HEALTH_METRICS.find((metric) => metric.id === id);

/** A metric's name in words: "Heart rate". */
export const metricLabel = (id: string) => metricOf(id)?.label ?? id;
export const metricUnit = (id: string) => metricOf(id)?.unit ?? '';

/** One day's readings as curves, in the order the metrics are read. */
export function dayCurves(readings: DayReading[]): DayCurve[] {
    return HEALTH_METRICS.map((metric) => ({
        id: metric.id,
        label: metric.label,
        unit: metric.unit,
        points: readings
            .filter((reading) => reading.metric === metric.id)
            .map(({ minute, value }) => ({ minute, value })),
    })).filter((curve) => curve.points.length > 0);
}

/** The lowest and the highest reading of one metric that day, with when. */
export function dayExtremes(
    readings: DayReading[],
    metric: string
): { low: DayReading; high: DayReading } | null {
    const own = readings.filter((reading) => reading.metric === metric);
    if (own.length === 0) return null;
    let low = own[0];
    let high = own[0];
    for (const reading of own) {
        if (reading.value < low.value) low = reading;
        if (reading.value > high.value) high = reading;
    }
    return { low, high };
}

/** "every 2 minutes", "every 45 seconds". */
export function formatEvery(seconds: number): string {
    if (seconds < 50) {
        const n = Math.round(seconds);
        return `every ${n.toLocaleString()} second${n === 1 ? '' : 's'}`;
    }
    const n = Math.round(seconds / 60);
    return n === 1 ? 'every minute' : `every ${n.toLocaleString()} minutes`;
}

/** Minutes after midnight on a clock: "04:12". */
export function clock(minute: number): string {
    const whole = Math.round(minute);
    return `${String(Math.floor(whole / 60) % 24).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

/** A full day, but not the record. */
export function focusDay(days: HealthDay[]): string | null {
    if (days.length === 0) return null;
    const ranked = [...days].sort((a, b) => a.readings - b.readings || (a.date < b.date ? -1 : 1));
    return ranked[Math.round(0.85 * (ranked.length - 1))].date;
}
