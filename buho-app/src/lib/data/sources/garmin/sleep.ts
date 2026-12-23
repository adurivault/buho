import type { DecodedFit } from '#lib/data/formats/fit/decode.ts';
import { localOffsetMinutes } from '#lib/data/formats/fit/units.ts';
import type { SleepStretch } from '#lib/types/sleep.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';
import { nearestOffset, type OffsetAt } from '../timeZones';

/**
 * Garmin's nights, from the one place its export tells them: the
 * `…_sleepData.json` files, a list of nights for every hundred days.
 *
 * The watch's own `.fit` sleep files look like the better source and are not:
 * they hold a level a minute that is only ever "awake" or "unmeasurable". What
 * was light, deep or REM is worked out by Garmin's servers, and comes back as a
 * total for the night, with no word of when. So a night here is one stretch,
 * from falling asleep to waking up.
 */

/** A night, as much of it as is read. */
interface RawGarminNight {
    /** "2024-05-01T21:40:00.0", UTC. */
    sleepStartTimestampGMT?: string | null;
    sleepEndTimestampGMT?: string | null;
    awakeSleepSeconds?: number | null;
    deepSleepSeconds?: number | null;
}

/** What the files are called, in every export. */
export const SLEEP_FILE = /_sleepData\.json$/i;

function utcMs(text: string | null | undefined): number {
    return text ? Date.parse(`${text.replace(/\.\d+$|Z$/g, '')}Z`) : NaN;
}

/**
 * The watch's offset over time. A night names no zone, but the monitoring files
 * written around it carry both clocks, several a day, wherever their owner was.
 *
 * @param fallback for an export without a single one of them.
 */
export function offsetTimeline(monitoring: DecodedFit[], fallback: OffsetAt): OffsetAt {
    const known = monitoring.flatMap(({ monitoringInfoMesgs: [info] }) => {
        const offset = localOffsetMinutes(info as never);
        const at = info?.timestamp;
        return offset !== null && at instanceof Date ? [{ ms: at.getTime(), offset }] : [];
    });
    return nearestOffset(known, fallback);
}

/** The nights of one file. */
export function parseSleepNights(nights: unknown, offsetAt: OffsetAt): SleepStretch[] {
    if (!Array.isArray(nights)) return [];
    return (nights as RawGarminNight[]).flatMap((night) => {
        const startMs = utcMs(night?.sleepStartTimestampGMT);
        const endMs = utcMs(night?.sleepEndTimestampGMT);
        if (!(endMs > startMs)) return [];
        // A night the watch did not see still gets a window, the hours its owner
        // usually sleeps. Nothing was measured in it, and it has no stages.
        if (night.deepSleepSeconds == null) return [];
        const offset = offsetAt(startMs);
        const timestamp = wallClock(startMs, offset);
        return [
            {
                source: 'garmin',
                timestamp,
                date: wallClockDate(startMs, offset),
                endTimestamp: wallClock(endMs, offset),
                stage: 'asleep' as const,
                night: timestamp,
                sleptMinutes: Math.max(
                    0,
                    (endMs - startMs) / 60_000 - (night.awakeSleepSeconds ?? 0) / 60
                ),
            },
        ];
    });
}
