import { pieces } from '#lib/data/formats/jsonItems.ts';
import type { SleepStretch } from '#lib/types/sleep.ts';
import type { HealthReading } from '#lib/types/health.ts';
import type { GaitReading, StepPacket } from '#lib/types/steps.ts';
import type { ActivityRow } from '#lib/types/googleActivity.ts';
import type { LocationSegment } from '#lib/types/positions.ts';
import type { ParsedThreadDraft } from '#lib/types/messages.ts';
import type { Play } from '#lib/types/play.ts';
import type { PhotoFace, PhotoRow } from '#lib/types/photos.ts';
import type { Viewing } from '#lib/types/watching.ts';

/**
 * One file the user handed over, wherever it came from — a zip entry, a file
 * inside a picked folder, or a lone file. Reading is lazy on purpose: a
 * messages export is mostly binary attachments, and none of them is ever read.
 */
export interface ImportEntry {
    /** Archive- or folder-relative, e.g. "messages/inbox/x/message_1.json". */
    path: string;
    /** Basename, e.g. "message_1.json". */
    name: string;
    /**
     * The zip it came out of, by name and without the extension. For the exports
     * that say something only there: an iPhone's WhatsApp chat is a `_chat.txt`,
     * and who it is with is the zip's name.
     */
    archive?: string;
    /**
     * The first `length` characters, for routing.
     *
     * Routing sniffs *every* entry in the drop, so this must neither memoize nor
     * — where the backing store allows it — materialize more than the head.
     * A Takeout folder is a handful of files tens of megabytes each; caching
     * their heads would mean holding the whole import in memory before a single
     * row is parsed.
     */
    peek(length: number): Promise<string>;
    /** The full contents. Read once, by the parser that claimed the entry. */
    text(): Promise<string>;
    /** The raw bytes. Read once, by the parser that claimed the entry. */
    bytes(): Promise<Uint8Array>;
    /**
     * The raw bytes a piece at a time, for a file that may be too large to hold:
     * read it with {@link chunksOf}. Absent from an entry already in memory.
     */
    chunks?(): AsyncIterable<Uint8Array>;
}

/** An entry's bytes a piece at a time, whether or not it can hand them out that way. */
export async function* chunksOf(entry: ImportEntry): AsyncGenerator<Uint8Array> {
    yield* entry.chunks?.() ?? pieces(await entry.bytes());
}

/**
 * What surrounds an entry in the same drop. Some questions can't be answered by
 * one file alone: a Messenger thread and an Instagram thread are byte-for-byte
 * the same schema, and only the paths around them say which service it is.
 */
export interface ArchiveContext {
    /** Every path in the drop, lowercased. */
    paths: string[];
    /** True if any path contains the segment. */
    hasPathSegment(segment: string): boolean;
}

/** Number of leading characters a parser gets to sniff before committing. */
export const PEEK_LENGTH = 2048;

/**
 * What a parser read, by kind of row. An export can hold several: a Garmin one
 * carries tracks, steps and heart rate in the same files, and each file goes to
 * one parser, which decodes it once.
 */
export interface ParsedRows {
    plays?: Play[];
    viewings?: Viewing[];
    threads?: ParsedThreadDraft[];
    activity?: ActivityRow[];
    positions?: LocationSegment[];
    steps?: StepPacket[];
    /** How those steps were walked. Only a phone measures it. */
    gait?: GaitReading[];
    /** Heart rate, stress and breathing. */
    health?: HealthReading[];
    sleep?: SleepStretch[];
    photos?: PhotoRow[];
    /** The people's faces in those photos, with what Photos guessed about each. */
    photoFaces?: PhotoFace[];
}

export interface SourceParser {
    /** Stable id, used in logs, analytics and tests. */
    id: string;
    /**
     * How confident this parser is that the entry is its own, from the path and
     * the first {@link PEEK_LENGTH} characters. 0 means "not mine"; the highest
     * score wins. Must stay cheap — it runs against every entry.
     */
    match(entry: ImportEntry, peek: string): number;
    /** Read the entries this parser won. */
    parse(entries: ImportEntry[], ctx: ArchiveContext): Promise<ParsedRows>;
}

/** What a routing pass concluded, so the UI can report it. */
export interface RoutingResult {
    /** Entries grouped by the parser that claimed them. */
    matched: Map<SourceParser, ImportEntry[]>;
    /** Readable entries no parser recognised. */
    unmatched: ImportEntry[];
}
