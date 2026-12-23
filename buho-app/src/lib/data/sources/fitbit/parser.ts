import { csvHeader, forEachCsvRow } from '#lib/data/formats/csv.ts';
import type { HealthReading } from '#lib/types/health.ts';
import type { SleepStretch } from '#lib/types/sleep.ts';
import type { StepPacket } from '#lib/types/steps.ts';
import { isKnownZone, offsetMinutesAt } from '../timeZones';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { heartRateOf, markWorn, stepsOf } from './minutes';
import { parseNights } from './sleep';

/**
 * A Fitbit account, as Google Takeout hands it over (and as Fitbit did before it):
 * a folder of a hundred kinds of files, of which four are read.
 *
 * The newer exports hold the heart rate and the steps twice, as these JSON files
 * and as spreadsheets in `Physical Activity_GoogleData`. The JSON is in the older
 * ones too, so it is the copy read.
 */

const HEART_RATE = /^heart_rate-\d{4}-\d{2}-\d{2}\.json$/i;
const STEPS = /^steps-\d{4}-\d{2}-\d{2}\.json$/i;
const SLEEP = /^sleep-\d{4}-\d{2}-\d{2}\.json$/i;
const VARIABILITY = /^Heart Rate Variability Details - .*\.csv$/i;
const PROFILE = /^Profile\b.*\.csv$/i;

/** The time zone set in the account; the reader's own when the export has no profile. */
async function zoneOf(profile: ImportEntry | undefined): Promise<string> {
    let zone = '';
    if (profile) {
        await forEachCsvRow(chunksOf(profile), ['timezone'], (row) => (zone ||= row.timezone));
    }
    return isKnownZone(zone) ? zone : Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Heart rate variability: the RMSSD of every five minutes of a night, written like
 * the nights on the clock of where they were slept.
 */
async function variabilityOf(entry: ImportEntry): Promise<HealthReading[]> {
    const out: HealthReading[] = [];
    await forEachCsvRow(chunksOf(entry), ['timestamp', 'rmssd'], ({ timestamp, rmssd }) => {
        const value = Number(rmssd);
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(timestamp) || !(value > 0)) return;
        out.push({
            source: 'fitbit',
            timestamp: timestamp.slice(0, 19).replace('T', ' '),
            date: timestamp.slice(0, 10),
            metric: 'hrv_rmssd',
            value,
        });
    });
    return out;
}

export const fitbitParser: SourceParser = {
    id: 'fitbit',

    match(entry: ImportEntry, peek: string): number {
        const { name } = entry;
        if (HEART_RATE.test(name)) return peek.includes('"bpm"') ? 1 : 0;
        if (STEPS.test(name)) return /"dateTime"/.test(peek) ? 1 : 0;
        if (SLEEP.test(name)) return /"logId"/.test(peek) ? 1 : 0;
        if (VARIABILITY.test(name)) return 1;
        return PROFILE.test(name) && csvHeader(peek).includes('timezone') ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const zone = await zoneOf(entries.find(({ name }) => PROFILE.test(name)));
        const offsetAt = (ms: number) => offsetMinutesAt(zone, ms);
        const health: HealthReading[] = [];
        const steps: StepPacket[] = [];
        const sleep: SleepStretch[] = [];

        for (const entry of entries) {
            try {
                if (VARIABILITY.test(entry.name)) {
                    for (const reading of await variabilityOf(entry)) health.push(reading);
                } else if (!PROFILE.test(entry.name)) {
                    // A day or a month at a time, each small enough to parse whole.
                    const rows: unknown = JSON.parse(await entry.text());
                    if (HEART_RATE.test(entry.name)) {
                        for (const reading of heartRateOf(rows, offsetAt)) health.push(reading);
                    } else if (STEPS.test(entry.name)) {
                        for (const packet of stepsOf(rows, offsetAt)) steps.push(packet);
                    } else {
                        for (const stretch of parseNights(rows)) sleep.push(stretch);
                    }
                }
            } catch {
                // One damaged day among thousands.
            }
        }

        const pulse = health.filter(({ metric }) => metric === 'heart_rate');
        return { steps: markWorn(steps, pulse), health, sleep };
    },
};
