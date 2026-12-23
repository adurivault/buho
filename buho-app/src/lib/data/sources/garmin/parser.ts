import {
    decodeFit,
    FIT_ACTIVITY,
    FIT_MONITORING,
    type DecodedFit,
} from '#lib/data/formats/fit/decode.ts';
import { markWorn, stepPacketsFromFiles } from '#lib/data/sources/garmin/stepPackets.ts';
import {
    healthReadingsFromFiles,
    hrvReadingsFromFiles,
} from '#lib/data/sources/garmin/healthReadings.ts';
import { offsetTimeline, parseSleepNights, SLEEP_FILE } from '#lib/data/sources/garmin/sleep.ts';
import { trackSegmentsFromFiles } from '#lib/data/sources/garmin/tracks.ts';
import { readerOffset } from '../timeZones';
import type { ImportEntry, ParsedRows, SourceParser } from '../types';

/**
 * Garmin Connect's "Export Your Data" archive.
 *
 * Nearly everything worth reading is in the `.fit` files, roughly ten thousand of
 * them inside a zip nested in the export zip: `activity` files hold GPS tracks,
 * which join Google Timeline in the positions table, `monitoringB` files the
 * all-day step counters and the pulse, and others heart rate variability.
 *
 * The JSON that surrounds them is daily roll-ups and performance indices, left
 * alone since the `.fit` files are what they were computed from. The nights are
 * the exception (see `sleep.ts`).
 */
export const garminFitParser: SourceParser = {
    id: 'garmin',

    match(entry: ImportEntry): number {
        // The names are proof on their own: no other export Buho reads ships
        // either, and a `.fit` has no head to sniff anyway.
        return /\.fit$/i.test(entry.name) || SLEEP_FILE.test(entry.name) ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const activities: DecodedFit[] = [];
        const monitoring: DecodedFit[] = [];
        const variability: DecodedFit[] = [];
        const nights: unknown[] = [];

        for (const entry of entries) {
            if (SLEEP_FILE.test(entry.name)) {
                try {
                    nights.push(JSON.parse(await entry.text()));
                } catch (error) {
                    console.warn(`Could not read "${entry.path}":`, error);
                }
                continue;
            }

            let decoded: DecodedFit | null;
            try {
                decoded = await decodeFit(await entry.bytes());
            } catch (error) {
                // Thousands of files written by several firmware versions over
                // years: one unreadable day shouldn't cost the user the rest.
                console.warn(`Could not read "${entry.path}":`, error);
                continue;
            }

            if (decoded?.fileType === FIT_ACTIVITY) activities.push(decoded);
            else if (decoded?.fileType === FIT_MONITORING) monitoring.push(decoded);
            else if (decoded?.hrvValueMesgs.length) variability.push(decoded);
        }

        // Same files, read a second way: the counters and the health readings
        // sit side by side in them.
        const health = healthReadingsFromFiles(monitoring);
        // Dropped without the files that say where the watch was, a night is read
        // on the clock of whoever is looking at it.
        const offsetAt = offsetTimeline(monitoring, readerOffset);
        return {
            positions: trackSegmentsFromFiles(activities),
            // Deferred to a single pass over every file: the counters are
            // cumulative and overlap across files, so packets can only be
            // derived once the whole export has been read. The pulse then says
            // which of them the watch was actually worn for.
            steps: markWorn(stepPacketsFromFiles(monitoring), health),
            health: [...health, ...hrvReadingsFromFiles(variability, offsetAt)],
            sleep: nights.flatMap((file) => parseSleepNights(file, offsetAt)),
        };
    },
};
