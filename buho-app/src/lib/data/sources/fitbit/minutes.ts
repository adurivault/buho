import type { HealthReading } from '#lib/types/health.ts';
import type { StepPacket } from '#lib/types/steps.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';
import type { OffsetAt } from '../timeZones';

/**
 * What a Fitbit writes all day: the heart rate every few seconds and the steps of
 * every minute, in a file a day and a file a month.
 *
 * "03/01/24 07:12:05" looks like the time on the wrist and is not: these files are
 * on UTC, where the nights next to them are on the local clock. Nothing in them
 * says where the wrist was, so they are put on the clock of the account's own
 * time zone.
 */

const MINUTE = 60_000;

/** "03/01/24 07:12:05", month first, on UTC. */
export function stampMs(text: unknown): number {
    const match =
        typeof text === 'string'
            ? /^(\d{2})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text)
            : null;
    if (!match) return NaN;
    const [month, day, year, hour, minute, second] = match.slice(1).map(Number);
    return Date.UTC(2000 + year, month - 1, day, hour, minute, second);
}

interface RawHeartRate {
    dateTime?: unknown;
    value?: { bpm?: number; confidence?: number };
}

/**
 * One file's heart rate, averaged over each minute: at a reading every five
 * seconds, a year is six million of them and no chart here shows two in a minute.
 */
export function heartRateOf(rows: unknown, offsetAt: OffsetAt): HealthReading[] {
    if (!Array.isArray(rows)) return [];
    const minutes = new Map<number, { sum: number; count: number }>();
    for (const { dateTime, value } of rows as RawHeartRate[]) {
        const at = stampMs(dateTime);
        const bpm = value?.bpm;
        // A confidence of nought is the tracker saying it felt no pulse.
        if (Number.isNaN(at) || !bpm || value?.confidence === 0) continue;
        const minute = Math.floor(at / MINUTE);
        const held = minutes.get(minute);
        if (held) {
            held.sum += bpm;
            held.count++;
        } else minutes.set(minute, { sum: bpm, count: 1 });
    }
    return [...minutes].map(([minute, { sum, count }]) => {
        const at = minute * MINUTE;
        const offset = offsetAt(at);
        return {
            source: 'fitbit',
            timestamp: wallClock(at, offset),
            date: wallClockDate(at, offset),
            metric: 'heart_rate',
            value: Math.round((sum / count) * 10) / 10,
        };
    });
}

interface RawSteps {
    dateTime?: unknown;
    value?: string | number;
}

/** One file's steps: a packet for every minute with any. */
export function stepsOf(rows: unknown, offsetAt: OffsetAt): StepPacket[] {
    if (!Array.isArray(rows)) return [];
    return (rows as RawSteps[]).flatMap(({ dateTime, value }) => {
        const from = stampMs(dateTime);
        const steps = Number(value);
        if (Number.isNaN(from) || !(steps > 0)) return [];
        const offset = offsetAt(from);
        const start = wallClock(from, offset);
        return [
            {
                source: 'fitbit' as const,
                timestamp: wallClock(from + MINUTE - 1000, offset),
                // The minute's own day: the last one ends on its last second.
                date: start.slice(0, 10),
                startTimestamp: start,
                steps,
                activeSeconds: null,
                spanSeconds: 60,
                distanceMeters: null,
                calories: null,
                cadenceSpm: null,
                intensity: null,
                runningSteps: null,
                runningActiveSeconds: null,
                worn: null,
            },
        ];
    });
}

/**
 * Say which packets the tracker was worn for: those of a minute with a pulse. One
 * without a heart-rate sensor cannot tell.
 */
export function markWorn(steps: StepPacket[], heartRate: HealthReading[]): StepPacket[] {
    if (heartRate.length === 0) return steps;
    const pulse = new Set(heartRate.map(({ timestamp }) => timestamp.slice(0, 16)));
    return steps.map((packet) => ({
        ...packet,
        worn: pulse.has(packet.startTimestamp.slice(0, 16)),
    }));
}
