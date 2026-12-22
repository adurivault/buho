/**
 * A stretch of time cut into calendar buckets, as fine as the room allows: a
 * strip a few pixels per bucket wide shows quarters over ten years, and days
 * over a month.
 */
import * as d3 from 'd3';
import {
    DAY_MS,
    formatDayMonth,
    formatMonth,
    formatMonths,
    formatShortDay,
    isoDay,
} from '#lib/utils/dates.ts';
import type { Domain } from './constellation';

export type BucketUnit = 'day' | 'week' | 'month' | 'quarter' | 'half' | 'year';

export interface TimeBuckets {
    unit: BucketUnit;
    /**
     * Where each bucket starts, then where the last one ends, in epoch ms read
     * as UTC. They are whole calendar units, so the outer two may run past the
     * stretch they were cut for.
     */
    edges: number[];
}

/** Finest first, with roughly how many days each lasts. */
const UNITS: { unit: BucketUnit; days: number; interval: d3.TimeInterval }[] = [
    { unit: 'day', days: 1, interval: d3.utcDay },
    { unit: 'week', days: 7, interval: d3.utcMonday },
    { unit: 'month', days: 30, interval: d3.utcMonth },
    { unit: 'quarter', days: 91, interval: d3.utcMonth.every(3)! },
    { unit: 'half', days: 182, interval: d3.utcMonth.every(6)! },
    { unit: 'year', days: 365, interval: d3.utcYear },
];

/** The finest buckets covering `domain` in about `most` of them. */
export function timeBuckets([start, end]: Domain, most: number): TimeBuckets {
    const span = (end - start) / DAY_MS;
    const { unit, interval } = UNITS.find(({ days }) => span / days <= most) ?? UNITS.at(-1)!;
    const starts = interval.range(interval.floor(new Date(start)), new Date(end));
    return { unit, edges: [...starts, interval.offset(starts.at(-1)!, 1)].map(Number) };
}

/**
 * Which bucket a day falls in, -1 for one outside them all. Looked up in a
 * table: this runs for every message on every frame of a brush.
 */
export function bucketFinder({ edges }: TimeBuckets): (dayStart: number) => number {
    const first = edges[0];
    const table = new Int32Array(Math.round((edges[edges.length - 1] - first) / DAY_MS));
    let bucket = 0;
    for (let day = 0; day < table.length; day++) {
        if (first + day * DAY_MS >= edges[bucket + 1]) bucket += 1;
        table[day] = bucket;
    }
    return (dayStart) => table[Math.floor((dayStart - first) / DAY_MS)] ?? -1;
}

/** A bucket in words: "14 Jul 2023", "Week of 10 Jul 2023", "Jul 2023", "Jul – Sep 2023", "2023". */
export function bucketLabel({ unit, edges }: TimeBuckets, index: number): string {
    const first = isoDay(edges[index]);
    if (unit === 'day') return formatShortDay(first);
    if (unit === 'week') return `Week of ${formatShortDay(first)}`;
    if (unit === 'month') return formatMonth(first);
    if (unit === 'year') return first.slice(0, 4);
    return formatMonths(first, isoDay(edges[index + 1] - DAY_MS));
}

/** What a label takes per character at `--text-label`, near enough to space them. */
const CHAR_PX = 6.7;
const LABEL_GAP = 10;
/** How far the outer labels may stick out of the strip. */
const OVERHANG = 6;

/**
 * The dates written over a strip `width` pixels wide: as many as fit without
 * touching. A strip has room for two or three, far fewer than a chart's axis:
 * the year alone where they all fall on New Year.
 */
export function stripTicks(domain: Domain, width: number): { label: string; left: number }[] {
    const x = d3.scaleUtc<number, number>().domain(domain).range([0, width]);
    for (let count = 8; count > 0; count--) {
        const days = x.ticks(count).map((tick) => isoDay(Number(tick)));
        const format = days.every((day) => day.endsWith('-01-01'))
            ? (day: string) => day.slice(0, 4)
            : days.every((day) => day.endsWith('-01'))
              ? formatMonth
              : formatDayMonth;
        const ticks = days.map((day) => {
            const label = format(day);
            const half = (label.length * CHAR_PX) / 2;
            return { label, left: x(new Date(`${day}T00:00:00Z`)), half };
        });
        const inside = ticks.filter(
            ({ left, half }) => left - half >= -OVERHANG && left + half <= width + OVERHANG
        );
        const apart = inside.every(
            ({ left, half }, i) =>
                i === 0 || left - half >= inside[i - 1].left + inside[i - 1].half + LABEL_GAP
        );
        if (apart && inside.length > 0) return inside.map(({ label, left }) => ({ label, left }));
    }
    return [];
}
