import type { DayAmount } from '#lib/data/queries/common.ts';
import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import {
    SPEED_BIN_KMH,
    type CadenceCount,
    type DayPacket,
    type SpeedBin,
} from '#lib/data/queries/stepsGuideQueries.ts';
import { CADENCE_BANDS } from '#lib/data/queries/stepsQueries.ts';
import type { RecordLine } from './jsonListing';
import { percent } from '#lib/utils/format.ts';
import { clock } from '#lib/utils/dates.ts';

/**
 * What the steps guides work out before drawing, as plain functions over
 * plain rows, so each figure their prose quotes can be tested.
 */

/**
 * Half an hour of a monitoring file, decoded: two counters written twice,
 * around a run. Invented, but in the watch's own shapes: `cycles` counts
 * strides, two steps each, from midnight.
 */
const COUNTER_READINGS = [
    { at: '07:00:00', type: 'walking', cycles: 310 },
    { at: '07:00:00', type: 'running', cycles: 0 },
    { at: '07:30:00', type: 'walking', cycles: 402 },
    { at: '07:30:00', type: 'running', cycles: 2310 },
] as const;

const steps = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'step' : 'steps'}`;

export function counterListing(): RecordLine[] {
    const [walk0, run0, walk1, run1] = COUNTER_READINGS;
    const notes = [
        `Walking, since midnight: ${steps(walk0.cycles * 2)}`,
        'Running, counted apart: none yet',
        `Half an hour later: ${steps((walk1.cycles - walk0.cycles) * 2)} more walking…`,
        `…and ${steps((run1.cycles - run0.cycles) * 2)} running`,
    ];
    return COUNTER_READINGS.map((reading, index) => ({
        // The file is binary: a line per write, its time, its activity type and
        // its count, with no JSON punctuation it does not have.
        value: `${reading.at.slice(0, 5)}  ${reading.type.padEnd(7)}  cycles  ${reading.cycles}`,
        tone: 'plain' as const,
        note: notes[index],
    }));
}

/**
 * One line of `export.xml`, its attributes laid out one to a line. Invented,
 * and read by the parser in the tests.
 */
const HEALTH_RECORD = [
    { text: '<Record', note: 'One record, on a single line of the file' },
    {
        text: ' type="HKQuantityTypeIdentifierStepCount"',
        note: 'What was measured, by Apple’s name for it',
    },
    { text: ' sourceName="Sam’s iPhone"', note: 'The device, or the app, that wrote it' },
    {
        text: ' device="&lt;&lt;HKDevice: 0x3021&gt;, name:iPhone, model:iPhone&gt;"',
        note: 'Missing for a copy made by another app',
    },
    { text: ' unit="count"' },
    { text: ' startDate="2024-01-15 07:52:10 +0200"', note: 'When the window opened…' },
    {
        text: ' endDate="2024-01-15 08:01:44 +0200"',
        note: '…and closed: nine and a half minutes later',
    },
    { text: ' value="812"/>', note: 'The steps counted in between' },
];

export const healthRecord = HEALTH_RECORD.map(({ text }) => text).join('');

export const healthListing: RecordLine[] = HEALTH_RECORD.map(({ text, note }, index) => ({
    indent: index === 0 ? 0 : 1,
    value: text.trim(),
    tone: 'plain',
    note,
}));

/** The walking speeds as rows, each half kilometre an hour against the most common one. */
export function speedRows(bins: SpeedBin[]): RankedRow[] {
    const total = bins.reduce((sum, bin) => sum + bin.readings, 0);
    const most = Math.max(0, ...bins.map((bin) => bin.readings));
    const speed = (kmh: number) =>
        kmh.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return bins
        .filter((bin) => bin.readings / total >= 0.005)
        .map((bin) => ({
            id: String(bin.from),
            label: `${speed(bin.from)} to ${speed(bin.from + SPEED_BIN_KMH)} km/h`,
            detail: null,
            figure: percent(bin.readings / total),
            share: bin.readings / most,
        }));
}

/** Steps a minute across a window, spread evenly: the watch says no more than that. */
export function stepsPerMinute(packet: DayPacket): number {
    return packet.steps / Math.max(1, packet.end - packet.start);
}

/**
 * A day's windows as bars, each spanning its window and standing as tall as
 * its steps a minute, against the day's busiest: the ones holding running
 * steps in ink, the rest pale. All in ink from a recorder that never tells
 * running apart.
 */
export function packetMarks(packets: DayPacket[], countsRunning = true): DayMark[] {
    const busiest = Math.max(0, ...packets.map(stepsPerMinute));
    return packets.map((packet, index) => ({
        id: String(index),
        start: packet.start,
        end: packet.end,
        title: `${clock(packet.start)}–${clock(packet.end)}`,
        lines: [
            steps(packet.steps),
            `${Math.round(stepsPerMinute(packet)).toLocaleString()} a minute`,
            ...(packet.runningSteps > 0 ? [`${packet.runningSteps.toLocaleString()} running`] : []),
        ],
        faint: countsRunning && packet.runningSteps === 0,
        level: busiest > 0 ? stepsPerMinute(packet) / busiest : 0,
    }));
}

/** The middle day: half the days below it, half above. */
export function medianSteps(days: DayAmount[]): number | null {
    if (days.length === 0) return null;
    const sorted = days.map((day) => day.value).sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The cadence bands in words, in order, each with its share of the steps. */
export function cadenceRows(counts: CadenceCount[]): RankedRow[] {
    const total = counts.reduce((sum, count) => sum + count.steps, 0);
    return CADENCE_BANDS.map((band, index) => {
        const count = counts.find((candidate) => candidate.band === index);
        const share = total > 0 ? (count?.steps ?? 0) / total : 0;
        const running = count && count.steps > 0 ? count.runningSteps / count.steps : 0;
        return {
            id: band.label,
            label: Number.isFinite(band.max)
                ? index === 0
                    ? `under ${band.max} a minute`
                    : `${band.min} to ${band.max} a minute`
                : `${band.min} a minute and up`,
            detail: running > 0 ? `${percent(running)} running` : null,
            figure: percent(share),
            share,
        };
    });
}

/** A window's length in words: "1 minute", "15 minutes", "2 hours". */
export function formatSpan(seconds: number): string {
    if (seconds < 90) return '1 minute';
    if (seconds < 5_400) return `${Math.round(seconds / 60).toLocaleString()} minutes`;
    const hours = Math.round(seconds / 3_600);
    return `${hours.toLocaleString()} ${hours === 1 ? 'hour' : 'hours'}`;
}
