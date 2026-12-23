import { csvHeader, forEachCsvRow, type CsvRow } from '#lib/data/formats/csv.ts';
import type { Viewing } from '#lib/types/watching.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';
import { readerOffset, type OffsetAt } from '../timeZones';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { deviceFamily } from '../watching';
import { readTitle } from './titles';

/**
 * A Netflix account's export: a zip of some twenty folders, one of which has
 * what was watched, by every profile of the account.
 *
 * The short list a profile's own page offers, `NetflixViewingHistory.csv`, is
 * left out: a title and a day, with no time and no length.
 */
const FILE = /^ViewingActivity\b.*\.csv$/i;

const COLUMNS = [
    'Profile Name',
    'Start Time',
    'Duration',
    'Attributes',
    'Title',
    'Supplemental Video Type',
    'Device Type',
    'Country',
] as const;

export type ViewingColumn = (typeof COLUMNS)[number];

/** "01:12:05" → seconds; null for anything else. */
export function readDuration(text: string): number | null {
    const parts = /^(\d+):(\d{2}):(\d{2})$/.exec(text);
    return parts ? Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : null;
}

/** The time a title was started, which the export writes on UTC. */
function readStart(text: string): number | null {
    const parts = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text);
    const ms = parts ? Date.parse(`${parts[1]}T${parts[2]}Z`) : NaN;
    return Number.isNaN(ms) ? null : ms;
}

/**
 * One row of the export; null for what is no viewing: a trailer, a clip playing
 * by itself behind the menu, a title opened and closed.
 */
export function viewingOf(
    row: CsvRow<ViewingColumn>,
    offsetAt: OffsetAt = readerOffset
): Viewing | null {
    if (row['Supplemental Video Type'] !== '') return null;
    const title = row.Title;
    const ms = readStart(row['Start Time']);
    const secondsWatched = readDuration(row.Duration);
    if (!title || ms === null || !secondsWatched) return null;

    const attributes = row.Attributes;
    const device = row['Device Type'];
    const offset = offsetAt(ms);
    return {
        source: 'netflix',
        timestamp: wallClock(ms, offset),
        date: wallClockDate(ms, offset),
        profile: row['Profile Name'],
        title,
        ...readTitle(title),
        secondsWatched,
        device: device || null,
        deviceFamily: deviceFamily(device),
        // "FR (France)"
        country: /^[A-Z]{2}\b/.exec(row.Country)?.[0] ?? null,
        // What nobody pressed play on says so: the next episode, most of the time.
        autoplayed: /autoplayed: user action: none/i.test(attributes),
    };
}

export const netflixParser: SourceParser = {
    id: 'netflix',

    match(entry: ImportEntry, peek: string): number {
        if (!FILE.test(entry.name)) return 0;
        const header = csvHeader(peek);
        return header.includes('Start Time') && header.includes('Title') ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const viewings: Viewing[] = [];
        for (const entry of entries) {
            await forEachCsvRow(chunksOf(entry), COLUMNS, (row) => {
                const viewing = viewingOf(row);
                if (viewing) viewings.push(viewing);
            });
        }
        return { viewings };
    },
};
