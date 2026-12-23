import { csvHeader, forEachCsvRow, type CsvRow } from '#lib/data/formats/csv.ts';
import type { Viewing } from '#lib/types/watching.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';
import { readerOffset, type OffsetAt } from '../timeZones';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { deviceFamily, type TitleParts } from '../watching';
import { readTitles } from './titles';

/**
 * Prime Video, out of the data Amazon sends on request: `Viewing History.csv`,
 * a row each time something played, trailers included.
 *
 * `Watch Events.csv`, beside it, is left out: one row per title, with the time
 * spent on it added up over the years and the date of the last time only.
 *
 * The file has some sixty columns, the city, the postcode and the internet
 * provider among them. Only these are read.
 */
const FILE = /^(?:(?:Digital\.)?PrimeVideo\.)?Viewing ?History\b.*\.csv$/i;

const START = 'Playback Start Datetime (UTC)';

const COLUMNS = [
    'Title',
    START,
    'Seconds Viewed',
    'Material Type Description',
    'Is Deleted',
    'Is Autoplay',
    'Profile Type',
    'Country Code',
    'Amazon Device Model Name',
    'Device Manufacturer Name',
    'Device Model',
    'Browser',
] as const;

type Column = (typeof COLUMNS)[number];

/** Nothing was watched before Amazon had videos: some rows are dated 1970. */
const FIRST_YEAR = 2006;

/** A cell's text: most have quotes of their own inside the file's, and an empty one says so. */
function textOf(cell: string): string {
    const text = cell.replace(/^"+|"+$/g, '').trim();
    return /^not (available|applicable)$/i.test(text) ? '' : text;
}

const flagOf = (text: string): boolean | null => (text === '' ? null : /^(yes|true)$/i.test(text));

/** "ADULT" → "Adult". */
const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

/**
 * One row of the export, but for what its title says; null for what is no
 * viewing: a trailer, a title closed at once, one taken out of the history.
 */
function sittingOf(
    cells: CsvRow<Column>,
    offsetAt: OffsetAt
): Omit<Viewing, keyof TitleParts> | null {
    const row = Object.fromEntries(
        COLUMNS.map((column) => [column, textOf(cells[column])])
    ) as CsvRow<Column>;
    if (/promo|trailer/i.test(row['Material Type Description'])) return null;
    if (flagOf(row['Is Deleted'])) return null;

    const title = row.Title;
    const ms = Date.parse(row[START]);
    const secondsWatched = Math.round(Number(row['Seconds Viewed']));
    if (!title || Number.isNaN(ms) || !(secondsWatched > 0)) return null;
    if (new Date(ms).getUTCFullYear() < FIRST_YEAR) return null;

    const model = [row['Device Manufacturer Name'], row['Device Model']].filter(Boolean).join(' ');
    const device = row['Amazon Device Model Name'] || model || row.Browser;
    const offset = offsetAt(ms);
    return {
        source: 'prime-video',
        timestamp: wallClock(ms, offset),
        date: wallClockDate(ms, offset),
        // Whether it is a child's: the export names no profile.
        profile: capitalised(row['Profile Type']),
        title,
        secondsWatched,
        device: device || null,
        deviceFamily: deviceFamily(`${device} ${model} ${row.Browser}`),
        country: /^[A-Z]{2}$/.test(row['Country Code']) ? row['Country Code'] : null,
        autoplayed: flagOf(row['Is Autoplay']),
    };
}

export async function readViewings(
    entries: ImportEntry[],
    offsetAt: OffsetAt = readerOffset
): Promise<Viewing[]> {
    const sittings: NonNullable<ReturnType<typeof sittingOf>>[] = [];
    for (const entry of entries) {
        await forEachCsvRow(chunksOf(entry), COLUMNS, (row) => {
            const sitting = sittingOf(row, offsetAt);
            if (sitting) sittings.push(sitting);
        });
    }
    const titles = readTitles(sittings.map(({ title }) => title));
    return sittings.map((sitting) => ({ ...sitting, ...titles.get(sitting.title)! }));
}

export const primeVideoParser: SourceParser = {
    id: 'prime-video',

    match(entry: ImportEntry, peek: string): number {
        return FILE.test(entry.name) && csvHeader(peek).includes(START) ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        return { viewings: await readViewings(entries) };
    },
};
