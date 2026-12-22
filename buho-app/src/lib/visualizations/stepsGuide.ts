import type { DayAmount } from '#lib/data/queries/common.ts';
import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type { CadenceCount, DayPacket } from '#lib/data/queries/stepsGuideQueries.ts';
import { CADENCE_BANDS } from '#lib/data/queries/stepsQueries.ts';
import type { RecordLine } from './jsonListing';
import { percent } from '#lib/utils/format.ts';
import { clock } from '#lib/utils/dates.ts';

/**
 * What the steps guide works out before drawing, as plain functions over
 * plain rows, so each figure its prose quotes can be tested.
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

/** Steps a minute across a window, spread evenly: the watch says no more than that. */
export function stepsPerMinute(packet: DayPacket): number {
    return packet.steps / Math.max(1, packet.end - packet.start);
}

/**
 * A day's windows as bars, each spanning its window and standing as tall as
 * its steps a minute, against the day's busiest: the ones holding running
 * steps in ink, the rest pale.
 */
export function packetMarks(packets: DayPacket[]): DayMark[] {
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
        faint: packet.runningSteps === 0,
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
