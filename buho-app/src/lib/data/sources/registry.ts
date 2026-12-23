import type { ParsedThread } from '#lib/types/messages.ts';
import {
    type ArchiveContext,
    type ImportEntry,
    type ParsedRows,
    type RoutingResult,
    type SourceParser,
    PEEK_LENGTH,
} from './types';
import { appleHealthParser } from './appleHealth/parser';
import { appleMusicParser } from './appleMusic/parser';
import { applePhotosParser } from './applePhotos/parser';
import { appleTvParser } from './appleTv/parser';
import { arcParser } from './arc/parser';
import { READ_CSV } from './csvFiles';
import { dawarichParser } from './dawarich/parser';
import { deezerXlsxParser } from './deezer/parser';
import { fitbitParser } from './fitbit/parser';
import { garminFitParser } from './garmin/parser';
import { googleActivityParser } from './googleActivity/parser';
import { googleTimelineParser } from './googleTimeline/parser';
import { imessageParser } from './imessage/parser';
import { lastfmJsonParser } from './lastfm/parser';
import { metaJsonParser } from './metaJson/parser';
import { netflixParser } from './netflix/parser';
import { normalizedJsonParser } from './normalizedJson/parser';
import { ouraParser } from './oura/parser';
import { primeVideoParser } from './primeVideo/parser';
import { spotifyJsonParser } from './spotify/parser';
import { stravaParser } from './strava/parser';
import { telegramJsonParser } from './telegramJson/parser';
import { whatsappTextParser } from './whatsappText/parser';

/**
 * Every source Buho can read. Adding one is a folder, a line here and
 * its entry in `catalog.ts`: the import and the storage don't move.
 */
export const SOURCE_PARSERS: SourceParser[] = [
    metaJsonParser,
    normalizedJsonParser,
    whatsappTextParser,
    telegramJsonParser,
    imessageParser,
    googleActivityParser,
    googleTimelineParser,
    arcParser,
    dawarichParser,
    garminFitParser,
    fitbitParser,
    ouraParser,
    appleHealthParser,
    stravaParser,
    spotifyJsonParser,
    appleMusicParser,
    deezerXlsxParser,
    lastfmJsonParser,
    netflixParser,
    primeVideoParser,
    appleTvParser,
    applePhotosParser,
];

/** Only these are ever opened; everything else is an attachment. */
const READABLE = /\.(json|jsonl|txt|gpx|tcx|xml)$/i;
/**
 * Opened for one file only, Apple Health's, which goes by a different name in
 * every language. Any other, its medical twin first, is an attachment like the
 * rest and not a file Buho failed to read.
 */
const APPLE_HEALTH_ONLY = /\.xml$/i;
/**
 * Formats routed on their path alone, without a peek.
 *
 * Two reasons land a format here, and both come out the same way. Some have no
 * head a `match` could read: Garmin's `.fit`, Deezer's `.xlsx` — itself a zip —
 * the `.gz` Strava wraps each of its tracks in, and the one Arc wraps each day
 * or month of its timeline in. The rest have one and nobody
 * sniffs it: a `.gpx` or a `.tcx` is claimed on its extension, since no other
 * export Buho reads ships either; so is a `.jsonl`, which only Dawarich writes.
 *
 * Skipping the peek also saves opening every file twice, and a Garmin export
 * holds ten thousand of them. Apple Photos' `Photos.sqlite` is binary, as is the database
 * behind Apple's Messages: a `.db`, or in an iPhone backup a file named after the
 * hash of its path.
 */
const NO_PEEK =
    /\.(fit|xlsx|gpx|tcx|jsonl)$|\.(fit|gpx|tcx|json)\.gz$|^Photos\.sqlite(-wal)?$|(\.db|^3d0d7e5fb2ce288813306e4d4636395e047a3d28)(-wal)?$/i;

export function buildArchiveContext(entries: ImportEntry[]): ArchiveContext {
    const paths = entries.map((e) => e.path.toLowerCase());
    return {
        paths,
        hasPathSegment: (segment: string) => {
            const needle = segment.toLowerCase();
            return paths.some((p) => p.includes(needle));
        },
    };
}

/**
 * Score every readable entry against every parser and group them by the winner.
 *
 * Routing is per **entry**, not per import: one dropped folder can legitimately
 * hold a Messenger archive next to a WhatsApp chat export, and forcing a single
 * verdict on the whole drop would silently discard one of them.
 */
export async function routeEntries(entries: ImportEntry[]): Promise<RoutingResult> {
    const matched = new Map<SourceParser, ImportEntry[]>();
    const unmatched: ImportEntry[] = [];

    for (const entry of entries) {
        const routedByPath = NO_PEEK.test(entry.name);
        if (!routedByPath && !READABLE.test(entry.name) && !READ_CSV.test(entry.name)) continue;

        let peek = '';
        if (!routedByPath) {
            try {
                peek = await entry.peek(PEEK_LENGTH);
            } catch {
                continue; // unreadable entry: not something to report as unrecognised
            }
        }

        let winner: SourceParser | null = null;
        let bestScore = 0;
        for (const parser of SOURCE_PARSERS) {
            const score = parser.match(entry, peek);
            if (score > bestScore) {
                bestScore = score;
                winner = parser;
            }
        }

        if (!winner) {
            if (!APPLE_HEALTH_ONLY.test(entry.name)) unmatched.push(entry);
            continue;
        }
        const list = matched.get(winner);
        if (list) list.push(entry);
        else matched.set(winner, [entry]);
    }

    return { matched, unmatched };
}

/** A parser that claimed files and then threw. */
export interface ParserFailure {
    /** Its `SOURCE_PARSERS` id. */
    parser: string;
    /** For the analytics, which report where in our code it broke, never what it said. */
    error: unknown;
}

/**
 * Everything one drop yielded, by kind of row. A single folder can carry several
 * at once — a Takeout next to a Messenger archive — so this is a record of what
 * was found, not a verdict on what the drop "is".
 */
export interface DropResult extends Required<Omit<ParsedRows, 'threads'>> {
    threads: ParsedThread[];
    /** Files that were readable but belonged to no known service. */
    unrecognisedFiles: number;
    /**
     * Survivable — the other services in the drop still land — which is why it
     * is reported: the import looks successful and simply misses a dataset.
     */
    failures: ParserFailure[];
}

/**
 * Append one array to another without spreading it.
 *
 * `target.push(...source)` passes every element as an argument, and an engine
 * caps how many a call may take: a Garmin export yields ~300k track points in
 * one parse.
 */
function appendAll<T>(target: T[], source: T[]): void {
    for (const item of source) target.push(item);
}

/** A drop with nothing in it yet. */
export const emptyDrop = (): DropResult => ({
    plays: [],
    viewings: [],
    threads: [],
    activity: [],
    positions: [],
    steps: [],
    gait: [],
    health: [],
    sleep: [],
    photos: [],
    photoFaces: [],
    unrecognisedFiles: 0,
    failures: [],
});

/** Route a drop, then let each winning parser read what it claimed. */
export async function readDrop(entries: ImportEntry[]): Promise<DropResult> {
    const ctx = buildArchiveContext(entries);
    const { matched, unmatched } = await routeEntries(entries);
    const drop = { ...emptyDrop(), unrecognisedFiles: unmatched.length };

    for (const [parser, claimed] of matched) {
        try {
            const { threads = [], ...rows } = await parser.parse(claimed, ctx);
            // Routing knows which export a thread came out of; its parser doesn't.
            for (const thread of threads) drop.threads.push({ ...thread, sourceId: parser.id });
            for (const kind of Object.keys(rows) as (keyof typeof rows)[]) {
                appendAll<unknown>(drop[kind], rows[kind] ?? []);
            }
        } catch (error) {
            // One malformed service shouldn't sink an import that also carries a
            // perfectly good one.
            console.error(`Source parser "${parser.id}" failed:`, error);
            drop.failures.push({ parser: parser.id, error });
        }
    }

    return drop;
}
