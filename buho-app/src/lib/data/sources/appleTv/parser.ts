import { csvHeader, forEachCsvRow, type CsvRow } from '#lib/data/formats/csv.ts';
import type { Viewing } from '#lib/types/watching.ts';
import { wallClock, wallClockDate } from '#lib/utils/dates.ts';
import { instantOf } from '../appleMusic/plays';
import { readerOffset, type OffsetAt } from '../timeZones';
import { chunksOf, type ImportEntry, type ParsedRows, type SourceParser } from '../types';
import { deviceFamily, type TitleParts } from '../watching';

/**
 * Apple TV, out of the same export as Apple Music ("Apple Media Services
 * information"): `Video Play Activity.csv`, a row each time a video stopped in
 * the TV app, for the films and series Apple plays itself.
 *
 * `TV App Favorites and Activity.json` is left out. It does have the other
 * services watched through the app, but as the place each title was left at: a
 * date and a position, not a length.
 *
 * As with the music, a row is not a sitting. A pause or a jump ahead ends one
 * and starts another, and a single stop can be written several times; those are
 * put back together here.
 */
const FILE = /^Video Play Activity\b.*\.csv$/i;

const COLUMNS = [
    'Action Type',
    'Content Sub-Type',
    // The series, whatever its name says. The episode's own name is the title.
    'Content Episode Name',
    'Content Season Name',
    'Content Title',
    'Episode Number',
    'UTC Start Time',
    'UTC End Time',
    'Feature Play Duration',
    'Play Duration',
    'Hardware Family',
    'Hardware Model',
    'Is User Agent Web',
] as const;

type Row = CsvRow<(typeof COLUMNS)[number]>;

/** One row, once its times are numbers. */
interface Stretch extends TitleParts {
    title: string;
    startMs: number;
    endMs: number;
    playedMs: number;
    device: string;
    web: boolean;
}

/** Left for longer than this, and the title was started again rather than resumed. */
const RESUMED_WITHIN_MS = 15 * 60_000;

const numberOf = (text: string): number => (Number.isFinite(Number(text)) ? Number(text) : 0);

function titleOf(row: Row): (TitleParts & { title: string }) | null {
    const named = row['Content Title'];
    const showTitle = row['Content Episode Name'] || named;
    if (!showTitle) return null;

    const season = row['Content Season Name'] || null;
    // Written "3.0".
    const episodeNumber = Math.trunc(numberOf(row['Episode Number'])) || null;
    if (!season && !episodeNumber) {
        return {
            title: showTitle,
            showTitle,
            kind: 'film',
            season: null,
            episode: null,
            episodeNumber: null,
        };
    }
    const episode = named && named !== showTitle ? named : null;
    return {
        title: [showTitle, season, episode ?? (episodeNumber && `Episode ${episodeNumber}`)]
            .filter(Boolean)
            .join(': '),
        showTitle,
        kind: 'series',
        season,
        episode,
        episodeNumber,
    };
}

/** One row as a stretch of watching; null for what is none. */
function stretchOf(row: Row): Stretch | null {
    // The same file logs what was pressed. Only a stop says how long it played.
    if (row['Action Type'] && !/^stop$/i.test(row['Action Type'])) return null;
    if (/promo|preview|trailer|bonus/i.test(row['Content Sub-Type'])) return null;
    const title = titleOf(row);
    const start = instantOf(row['UTC Start Time']);
    const end = instantOf(row['UTC End Time']);
    // The feature alone, without what played ahead of it.
    const playedMs = numberOf(row['Feature Play Duration'] || row['Play Duration']);
    if (!title || (start === null && end === null) || playedMs <= 0) return null;

    const startMs = start ?? end! - playedMs;
    return {
        ...title,
        startMs,
        endMs: Math.max(end ?? 0, startMs + playedMs),
        playedMs,
        device: row['Hardware Model'] || row['Hardware Family'],
        web: /^(yes|true)$/i.test(row['Is User Agent Web']),
    };
}

/** The stretches with every sitting put back in one piece, in the order they were watched. */
function inOnePiece(stretches: Stretch[]): Stretch[] {
    const sittings: Stretch[] = [];
    // The longest first among those that start together: the others are the same stop.
    const ordered = [...stretches].sort((a, b) => a.startMs - b.startMs || b.playedMs - a.playedMs);
    let previous: Stretch | null = null;
    for (const next of ordered) {
        if (previous?.startMs === next.startMs && previous.title === next.title) continue;
        previous = next;
        const last = sittings.at(-1);
        if (last?.title !== next.title || next.startMs - last.endMs > RESUMED_WITHIN_MS) {
            sittings.push({ ...next });
            continue;
        }
        last.endMs = Math.max(last.endMs, next.endMs);
        // Two rows can cover the same minutes, which were watched once.
        last.playedMs = Math.min(last.playedMs + next.playedMs, last.endMs - last.startMs);
    }
    return sittings;
}

export async function readViewings(
    entries: ImportEntry[],
    offsetAt: OffsetAt = readerOffset
): Promise<Viewing[]> {
    const stretches: Stretch[] = [];
    for (const entry of entries) {
        await forEachCsvRow(chunksOf(entry), COLUMNS, (row) => {
            const stretch = stretchOf(row);
            if (stretch) stretches.push(stretch);
        });
    }

    return inOnePiece(stretches).flatMap((sitting): Viewing[] => {
        const { startMs, playedMs, device, web, title } = sitting;
        const { showTitle, kind, season, episode, episodeNumber } = sitting;
        const secondsWatched = Math.round(playedMs / 1000);
        if (secondsWatched === 0) return [];
        const offset = offsetAt(startMs);
        return [
            {
                source: 'apple-tv',
                timestamp: wallClock(startMs, offset),
                date: wallClockDate(startMs, offset),
                // One Apple account, one person.
                profile: '',
                title,
                showTitle,
                kind,
                season,
                episode,
                episodeNumber,
                secondsWatched,
                device: device || null,
                deviceFamily: deviceFamily(web ? `${device} browser` : device),
                // The file has the country of the account, not where it was watched.
                country: null,
                autoplayed: null,
            },
        ];
    });
}

export const appleTvParser: SourceParser = {
    id: 'apple-tv',

    match(entry: ImportEntry, peek: string): number {
        if (!FILE.test(entry.name)) return 0;
        // The times are at the far end of some 120 columns, past what is peeked at.
        return csvHeader(peek).includes('Content Title') ? 1 : 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        return { viewings: await readViewings(entries) };
    },
};
