import type { SleepSpan, SleepStage } from '#lib/types/sleep.ts';

/**
 * Apple Health's nights.
 *
 * Unlike the rest of the file, they are read whoever wrote them. A watch or an
 * app that shares its nights with Health is often the only one to say when each
 * stage came: Garmin's own export does not. Several of them can hold the same
 * night, so one is kept for each, whole: stages from one and a bedtime from
 * another would make a night nobody recorded.
 */

/** A sleep record as the scan keeps it. */
export interface SleepRecord extends SleepSpan {
    /** The app or device that wrote it. */
    writer: string;
}

const STAGES: Record<string, SleepStage> = {
    InBed: 'in_bed',
    // Before iOS 16 there was one kind of sleep, and it was called this.
    Asleep: 'asleep',
    AsleepUnspecified: 'asleep',
    AsleepCore: 'light',
    AsleepDeep: 'deep',
    AsleepREM: 'rem',
    Awake: 'awake',
};

/** The stage of a record's `value`, or null for one this version does not know. */
export const stageOf = (value: string): SleepStage | null =>
    STAGES[value.replace('HKCategoryValueSleepAnalysis', '')] ?? null;

/** Longer than this without a record, and the next one is another night. */
const NIGHT_GAP_MS = 2 * 3600_000;

/** One night of one writer. */
interface Night {
    startMs: number;
    endMs: number;
    spans: SleepSpan[];
    /** 2 with stages, 1 with sleep, 0 with a time in bed only. */
    detail: number;
}

const minutes = ({ startMs, endMs }: SleepSpan) => (endMs - startMs) / 60_000;

export const isAsleep = (stage: SleepStage) => stage !== 'awake' && stage !== 'in_bed';

function nightsOf(records: SleepRecord[]): Night[] {
    const nights: Night[] = [];
    const sorted = [...records].sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs);
    for (const { startMs, endMs, stage } of sorted) {
        let night = nights.at(-1);
        if (!night || startMs - night.endMs > NIGHT_GAP_MS) {
            night = { startMs, endMs, spans: [], detail: 0 };
            nights.push(night);
        }
        night.endMs = Math.max(night.endMs, endMs);
        night.spans.push({ startMs, endMs, stage });
        const detail = isAsleep(stage) ? (stage === 'asleep' ? 1 : 2) : 0;
        night.detail = Math.max(night.detail, detail);
    }
    return nights;
}

/**
 * A night's spans with nothing said twice: "in bed" goes round the whole of it,
 * and a plain "asleep" round its stages, so each is kept only where it is all
 * there is.
 */
function flatten({ spans, detail }: Night): SleepSpan[] {
    if (detail === 0) return spans;
    return spans.filter(({ stage }) => stage !== 'in_bed' && (detail < 2 || stage !== 'asleep'));
}

/** One night at a time, each from the writer that knows the most about it. */
export function resolveNights(records: SleepRecord[]): SleepSpan[][] {
    const byWriter = new Map<string, SleepRecord[]>();
    for (const record of records) {
        if (!(record.endMs > record.startMs)) continue;
        const list = byWriter.get(record.writer);
        if (list) list.push(record);
        else byWriter.set(record.writer, [record]);
    }

    const slept = (night: Night) =>
        flatten(night)
            .filter(({ stage }) => isAsleep(stage))
            .reduce((total, span) => total + minutes(span), 0);
    const ranked = [...byWriter.values()]
        .flatMap(nightsOf)
        .sort((a, b) => b.detail - a.detail || slept(b) - slept(a) || a.startMs - b.startMs);

    const kept: Night[] = [];
    // By day, so that finding what a night overlaps does not look at every other.
    const byDay = new Map<number, Night[]>();
    const day = (ms: number) => Math.floor(ms / 86_400_000);
    for (const night of ranked) {
        const days = Array.from(
            { length: day(night.endMs) - day(night.startMs) + 1 },
            (_, i) => day(night.startMs) + i
        );
        const taken = days
            .flatMap((d) => byDay.get(d) ?? [])
            .some((other) => other.startMs < night.endMs && other.endMs > night.startMs);
        if (taken) continue;
        kept.push(night);
        for (const d of days) byDay.set(d, [...(byDay.get(d) ?? []), night]);
    }
    return kept.sort((a, b) => a.startMs - b.startMs).map(flatten);
}
