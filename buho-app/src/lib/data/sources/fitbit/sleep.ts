import type { SleepStage, SleepStretch } from '#lib/types/sleep.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';

/**
 * Fitbit's nights, from the `sleep-….json` files: a list of nights, each cut
 * into stretches with their stage.
 *
 * Their times are what the clock said where the night was slept, with no word of
 * the offset. That is just what the table keeps, so they are read as they stand.
 */

interface RawLevel {
    /** "2024-03-01T23:12:30.000", local. */
    dateTime?: string;
    level?: string;
    seconds?: number;
}

export interface RawNight {
    startTime?: string;
    endTime?: string;
    minutesAsleep?: number;
    levels?: {
        data?: RawLevel[];
        /** Times awake of three minutes or less, which `data` leaves inside a stage. */
        shortData?: RawLevel[];
    };
}

const STAGES: Record<string, SleepStage> = {
    deep: 'deep',
    light: 'light',
    rem: 'rem',
    wake: 'awake',
    // The older trackers, and the naps too short for stages, only know movement.
    // A restless minute is one Fitbit does not count as sleep.
    asleep: 'asleep',
    restless: 'awake',
    awake: 'awake',
};

interface Span {
    from: number;
    to: number;
    stage: SleepStage;
}

/** Digits of a clock, counted as if on UTC. */
const digitsMs = (text: string | undefined): number =>
    text ? Date.parse(`${text.replace(/\.\d+$/, '')}Z`) : NaN;

function spansOf(levels: RawLevel[] | undefined): Span[] {
    return (levels ?? []).flatMap(({ dateTime, level = '', seconds = 0 }) => {
        const from = digitsMs(dateTime);
        const stage = STAGES[level];
        return stage && from >= 0 && seconds > 0
            ? [{ from, to: from + seconds * 1000, stage }]
            : [];
    });
}

/** The stages with the short times awake cut out of them. */
function interrupted(stages: Span[], wakes: Span[]): Span[] {
    const sorted = [...wakes].sort((a, b) => a.from - b.from);
    return stages.flatMap((span) => {
        const out: Span[] = [];
        let from = span.from;
        for (const wake of sorted) {
            if (wake.to <= from || wake.from >= span.to || span.stage === 'awake') continue;
            if (wake.from > from) out.push({ ...span, from, to: wake.from });
            const to = Math.min(wake.to, span.to);
            out.push({ from: Math.max(from, wake.from), to, stage: 'awake' });
            from = to;
        }
        if (from < span.to) out.push({ ...span, from });
        return out;
    });
}

/** The nights of one file. */
export function parseNights(nights: unknown): SleepStretch[] {
    if (!Array.isArray(nights)) return [];
    return (nights as RawNight[]).flatMap((night) => {
        const start = digitsMs(night?.startTime);
        const end = digitsMs(night?.endTime);
        if (!(end > start)) return [];
        const cut = interrupted(spansOf(night.levels?.data), spansOf(night.levels?.shortData));
        const spans: Span[] = cut.length > 0 ? cut : [{ from: start, to: end, stage: 'asleep' }];
        const whole = cut.length === 0;
        return spans.map(({ from, to, stage }) => ({
            source: 'fitbit',
            timestamp: wallClock(from, 0),
            date: wallClockDate(from, 0),
            endTimestamp: wallClock(to, 0),
            stage,
            night: wallClock(start, 0),
            sleptMinutes: whole
                ? (night.minutesAsleep ?? (end - start) / 60_000)
                : stage === 'awake'
                  ? 0
                  : (to - from) / 60_000,
        }));
    });
}
