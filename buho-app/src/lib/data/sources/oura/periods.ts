import type { HealthMetric, HealthReading } from '#lib/types/health.ts';
import type { SleepStage, SleepStretch } from '#lib/types/sleep.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';
import type { OffsetAt } from '../timeZones';

/**
 * A ring's nights, one row of `sleepmodel.csv` each: when it began and ended, a
 * digit for the stage of every five minutes, and the pulse and its variability
 * over the same time.
 */

export const PERIOD_COLUMNS = [
    'type',
    'bedtime_start',
    'bedtime_end',
    'total_sleep_duration',
    'sleep_phase_30_sec',
    'sleep_phase_5_min',
    'heart_rate',
    'hrv',
] as const;

export type PeriodRow = Record<(typeof PERIOD_COLUMNS)[number], string>;

export interface Period {
    startMs: number;
    endMs: number;
    /** Minutes ahead of UTC, as the night was written. */
    offset: number;
    row: PeriodRow;
}

/** Hypnogram digits, from Oura's own documentation. */
const STAGES: Record<string, SleepStage> = { 1: 'deep', 2: 'light', 3: 'rem', 4: 'awake' };

/** An instant and the offset it is written with: "2024-03-01T23:40:00+01:00". */
export function readStamp(text: string): { ms: number; offset: number } | null {
    const match =
        /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:Z|([+-])(\d{2}):?(\d{2}))?$/.exec(
            text
        );
    if (!match) return null;
    const [, day, time, sign, hours = '0', minutes = '0'] = match;
    const offset = (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
    const ms = Date.parse(`${day}T${time}Z`) - offset * 60_000;
    return Number.isNaN(ms) ? null : { ms, offset: offset || 0 };
}

/** One row as a night; null for a rest without sleep, and for one its owner deleted. */
export function periodOf(row: PeriodRow): Period | null {
    if (row.type === 'rest' || row.type === 'deleted') return null;
    const start = readStamp(row.bedtime_start);
    const end = readStamp(row.bedtime_end);
    if (!start || !end || end.ms <= start.ms) return null;
    return { startMs: start.ms, endMs: end.ms, offset: start.offset, row };
}

/** A night's stretches: the same digit over and over is one of them. */
export function stretchesOf({ startMs, endMs, row }: Period, offsetAt: OffsetAt): SleepStretch[] {
    const [digits, seconds] = row.sleep_phase_30_sec
        ? [row.sleep_phase_30_sec, 30]
        : [row.sleep_phase_5_min, 300];
    const spans: { from: number; to: number; stage: SleepStage }[] = [];
    [...digits.replace(/\D/g, '')].forEach((digit, i) => {
        const from = startMs + i * seconds * 1000;
        const to = Math.min(endMs, from + seconds * 1000);
        const stage = STAGES[digit];
        if (!stage || from >= endMs) return;
        const last = spans.at(-1);
        if (last && last.stage === stage && last.to === from) last.to = to;
        else spans.push({ from, to, stage });
    });
    const whole = spans.length === 0;
    if (whole) spans.push({ from: startMs, to: endMs, stage: 'asleep' });

    const offset = offsetAt(startMs);
    return spans.map(({ from, to, stage }) => ({
        source: 'oura',
        timestamp: wallClock(from, offset),
        date: wallClockDate(from, offset),
        endTimestamp: wallClock(to, offset),
        stage,
        night: wallClock(startMs, offset),
        sleptMinutes: whole
            ? (Number(row.total_sleep_duration) || (endMs - startMs) / 1000) / 60
            : stage === 'awake'
              ? 0
              : (to - from) / 60_000,
    }));
}

interface Series {
    /** Seconds between two items. */
    interval?: number;
    items?: (number | null)[];
    timestamp?: string;
}

/** The readings of one of a night's two series, blank where the ring had none. */
export function seriesOf(json: string, metric: HealthMetric, offsetAt: OffsetAt): HealthReading[] {
    let series: Series | null;
    try {
        series = JSON.parse(json) as Series | null;
    } catch {
        return [];
    }
    const start = readStamp(series?.timestamp ?? '');
    const step = (series?.interval ?? 0) * 1000;
    if (!start || !(step > 0) || !Array.isArray(series?.items)) return [];
    return series.items.flatMap((value, i) =>
        value ? [reading(start.ms + i * step, metric, value, offsetAt)] : []
    );
}

export function reading(
    ms: number,
    metric: HealthMetric,
    value: number,
    offsetAt: OffsetAt
): HealthReading {
    const offset = offsetAt(ms);
    return {
        source: 'oura',
        timestamp: wallClock(ms, offset),
        date: wallClockDate(ms, offset),
        metric,
        value,
    };
}
