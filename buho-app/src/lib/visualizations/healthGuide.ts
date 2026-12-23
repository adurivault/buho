import type { DayCurve } from '#lib/components/guide/DayCurves.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type {
    DayReading,
    NightDetail,
    NightsSummary,
} from '#lib/data/queries/healthGuideQueries.ts';
import { HEALTH_METRICS } from '#lib/types/health.ts';
import { SLEEP_STAGES, type SleepStage } from '#lib/types/sleep.ts';
import { percent } from '#lib/utils/format.ts';
import { jsonLines, type RecordLine } from './jsonListing';

/**
 * What the health guides work out before drawing, as plain functions over
 * plain rows, so each figure its prose quotes can be tested.
 */

/** The signals the guides are about: what a watch writes all day long. */
export const GUIDE_METRICS = HEALTH_METRICS.filter(
    ({ id }) => id === 'heart_rate' || id === 'respiration' || id === 'stress'
);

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
    return GUIDE_METRICS.map((metric) => ({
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
export const EXAMPLE_RHYTHM: RhythmRow[] = GUIDE_METRICS.map((metric) => {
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

const metricOf = (id: string) => GUIDE_METRICS.find((metric) => metric.id === id);

/** A metric's name in words: "Heart rate". */
export const metricLabel = (id: string) => metricOf(id)?.label ?? id;
export const metricUnit = (id: string) => metricOf(id)?.unit ?? '';

/** One day's readings as curves, in the order the metrics are read. */
export function dayCurves(readings: DayReading[]): DayCurve[] {
    return GUIDE_METRICS.map((metric) => ({
        id: metric.id,
        label: metric.label,
        unit: metric.unit,
        points: readings
            .filter((reading) => reading.metric === metric.id)
            .map(({ minute, value }) => ({ minute, value })),
    })).filter((curve) => curve.points.length > 0);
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

/* --- the nights ------------------------------------------------------------------- */

/** An invented night as Oura writes it, a digit every five minutes from 23:20. */
export const EXAMPLE_PHASES = '4222211111112233222111112223332422211122233333222242233333322223333';

const PHASES: Record<string, SleepStage> = { 1: 'deep', 2: 'light', 3: 'rem', 4: 'awake' };
const PHASE_MINUTES = 5;
const EXAMPLE_START = -40;

/** The invented night, its stages and its variability: lowest in the first hours. */
export const EXAMPLE_NIGHT: NightDetail = (() => {
    const stretches: NightDetail['stretches'] = [];
    [...EXAMPLE_PHASES].forEach((digit, i) => {
        const start = EXAMPLE_START + i * PHASE_MINUTES;
        const last = stretches.at(-1);
        if (last?.stage === PHASES[digit]) last.end = start + PHASE_MINUTES;
        else stretches.push({ stage: PHASES[digit], start, end: start + PHASE_MINUTES });
    });
    return {
        start: EXAMPLE_START,
        end: stretches.at(-1)!.end,
        stretches,
        variability: [...EXAMPLE_PHASES].map((_, i) => ({
            minute: EXAMPLE_START + i * PHASE_MINUTES,
            value: Math.round(38 + i * 0.28 + 6 * Math.sin(i / 3.1) + 4 * Math.sin(i * 1.7)),
        })),
    };
})();

/** The same night as a Garmin's export has it: when it began and ended, and no stage. */
export const EXAMPLE_PLAIN_NIGHT: NightDetail = {
    ...EXAMPLE_NIGHT,
    stretches: [{ stage: 'asleep', start: EXAMPLE_NIGHT.start, end: EXAMPLE_NIGHT.end }],
};

/** The rows of a night's drawing, from awake down to the deepest sleep: those it has. */
const LANES: SleepStage[] = ['awake', 'rem', 'light', 'asleep', 'deep', 'in_bed'];
export const nightLanes = ({ stretches }: NightDetail): SleepStage[] =>
    LANES.filter((stage) => stretches.some((stretch) => stretch.stage === stage));

export const stageLabel = (stage: SleepStage): string =>
    SLEEP_STAGES.find(({ id }) => id === stage)!.label;

/**
 * The share of the nights in each stage, under it the export's own word for it.
 * None when they were never told apart: one row would say nothing.
 */
export function stageRows(
    { stages }: Pick<NightsSummary, 'stages'>,
    words: Partial<Record<SleepStage, string>>
): RankedRow[] {
    const told = LANES.flatMap((stage) => {
        const minutes = stages.find((one) => one.stage === stage)?.minutes ?? 0;
        return minutes > 0 && stage !== 'in_bed' ? [{ stage, minutes }] : [];
    });
    if (told.length < 2) return [];
    const total = told.reduce((sum, { minutes }) => sum + minutes, 0);
    return told.map(({ stage, minutes }) => ({
        id: stage,
        label: stageLabel(stage),
        detail: words[stage],
        figure: percent(minutes / total),
        share: minutes / total,
    }));
}

/* --- a reading, as each export writes it --------------------------------------------- */

/** Notes put beside the lines of these keys, the first time each comes. */
function noted(lines: RecordLine[], notes: Record<string, string>): RecordLine[] {
    const left = { ...notes };
    return lines.map((line) => {
        const note = line.key ? left[line.key] : undefined;
        if (note) delete left[line.key!];
        return note ? { ...line, note } : line;
    });
}

/** One heart rate of a Fitbit, invented. */
export const fitbitPulseListing: RecordLine[] = noted(
    jsonLines({ dateTime: '03/01/24 07:10:05', value: { bpm: 72, confidence: 2 } }),
    {
        dateTime: 'Month first, and in UTC',
        bpm: 'Beats a minute',
        confidence: 'How sure the tracker is, 0 to 3. At 0 it felt no pulse',
    }
);

/** One minute of a Fitbit's steps, invented. */
export const fitbitStepsListing: RecordLine[] = noted(
    jsonLines({ dateTime: '03/01/24 07:11:00', value: '104' }),
    { dateTime: 'The minute: month first, and in UTC', value: 'The steps taken in it' }
);

/** One night of `sleepmodel.csv`, invented: the columns worth a word out of some forty. */
export const ouraNightListing: RecordLine[] = [
    { value: 'sleepmodel.csv', tone: 'plain', note: 'One row a night, naps included' },
    ...(
        [
            ['type', 'long_sleep', 'A nap is a late_nap or a sleep'],
            ['bedtime_start', '2024-03-01T23:20:00+01:00', 'On your clock, with its offset'],
            ['bedtime_end', '2024-03-02T04:55:00+01:00', undefined],
            ['sleep_phase_5_min', `${EXAMPLE_PHASES.slice(0, 24)}…`, 'The stages, a digit each'],
            ['hrv', '{"interval": 300, "items": [38, 41, …]}', 'The variability, in one cell'],
            ['heart_rate', '{"interval": 300, "items": [58, 56, …]}', 'The pulse, likewise'],
        ] as const
    ).map(([key, value, note]) => ({ indent: 1, key, value, tone: 'plain' as const, note })),
];

/** A line of `export.xml`, an attribute a line. Invented. */
const xmlListing = (lines: [text: string, note?: string][]): RecordLine[] =>
    lines.map(([value, note], index) => ({
        indent: index === 0 ? 0 : 1,
        value,
        tone: 'plain',
        note,
    }));

export const applePulseListing = xmlListing([
    ['<Record', 'One reading, on a single line of the file'],
    ['type="HKQuantityTypeIdentifierHeartRate"', 'What was measured'],
    ['sourceName="Sam’s Apple Watch"', 'What measured it'],
    ['unit="count/min"'],
    ['startDate="2024-01-15 07:52:10 +0200"', 'When'],
    ['value="64"/>', 'Beats a minute'],
]);

export const appleNightListing = xmlListing([
    ['<Record', 'One stretch of a night: there are a dozen or two in each'],
    ['type="HKCategoryTypeIdentifierSleepAnalysis"'],
    ['sourceName="Sam’s Apple Watch"', 'What recorded it, or the app that copied it'],
    ['startDate="2024-01-15 01:12:30 +0200"', 'When this stage began…'],
    ['endDate="2024-01-15 01:41:00 +0200"', '…and ended'],
    ['value="HKCategoryValueSleepAnalysisAsleepDeep"/>', 'The stage'],
]);
