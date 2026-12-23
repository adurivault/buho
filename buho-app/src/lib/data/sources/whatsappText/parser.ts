import type { MediaKind, ParsedMessage, ParsedThreadDraft } from '#lib/types/messages.ts';
import type { ImportEntry, SourceParser, ParsedRows } from '../types';

/**
 * WhatsApp chat exports — the only source that isn't JSON.
 *
 * A chat is a flat text file, one message per line, in the *phone's* locale.
 * These grammars cover what ships in practice:
 *
 *   [06/03/2024, 14:32:01] Alice: hello        (iOS — brackets, seconds)
 *   06/03/2024, 14:32 - Alice: hello           (Android — dash)
 *   3/6/24, 2:32 PM - Alice: hello             (12-hour clock)
 *   6/3/2024, 2:32 p. m. - Alice: hola         (Spanish 12-hour clock)
 *   06/03/2024 à 14:32 - Alice : salut         (older French exports)
 *   2024-03-06 14:32 - Alice: hej              (year first: Sweden, Canada, Japan…)
 *
 * Three things make this harder than it looks, and each is handled below:
 * day/month order is ambiguous, messages can span several lines, and some lines
 * are system notices that never had a sender.
 */

/** Bidi and zero-width marks iOS sprinkles around timestamps. */
const INVISIBLE = /[\u200E\u200F\u202A-\u202E\uFEFF]/g;

/**
 * The time, after an "à" in older French exports, with an optional AM/PM: "PM",
 * "p.m.", "p. m.". Phones put no-break spaces around and inside it, which `\s`
 * covers.
 */
const TIME = String.raw`(?:à\s+)?(?<hour>\d{1,2}):(?<minute>\d{2})(?::(?<second>\d{2}))?(?:\s*(?<meridiem>[ap])\.?\s*m\b\.?)?`;

/**
 * A message header: date, time, then the separator. The sender is captured
 * separately because system lines have none.
 */
const HEADER_RE = new RegExp(
    String.raw`^\[?(?<day>\d{1,2})[/.-](?<month>\d{1,2})[/.-](?<year>\d{2,4}),?\s+${TIME}\]?\s*(?:-\s*)?(?<rest>.*)$`,
    'i'
);

/**
 * The same with the year first. Logs date their lines this way too, so here the
 * bracket or the dash after the time is required.
 */
const YEAR_FIRST_RE = new RegExp(
    String.raw`^(?<bracket>\[)?(?<year>\d{4})[/.-](?<month>\d{1,2})[/.-](?<day>\d{1,2}),?\s+${TIME}(?:\]|\s+-\s)\s*(?<rest>.*)$`,
    'i'
);

/** Inside the remainder of a header line, "Sender: text" — or a system notice. */
const SENDER_RE = /^([^:]{1,60}):\s?([\s\S]*)$/;

const ATTACHMENT_PATTERNS: Array<[RegExp, MediaKind]> = [
    [/\.(jpe?g|png|webp|heic)\b/i, 'photo'],
    [/\.(mp4|mov|3gp|mkv)\b/i, 'video'],
    [/\.(opus|m4a|mp3|aac|ogg)\b/i, 'voice'],
    [/\.gif\b/i, 'gif'],
];

/** Localized "media omitted" placeholders, in the languages we can cover. */
const MEDIA_OMITTED =
    /<(médias?|media) (omis|omitted)>|image omitted|video omitted|audio omitted|sticker omitted|GIF omitted|<Media omitted>/i;

interface HeaderMatch {
    day: number;
    month: number;
    year: number;
    hour: number;
    minute: number;
    second: number;
    meridiem: 'a' | 'p' | null;
    /** The year led, so `day` and `month` are what they say. */
    yearFirst: boolean;
    rest: string;
}

function matchHeader(line: string): HeaderMatch | null {
    const yearFirst = YEAR_FIRST_RE.exec(line)?.groups;
    const groups = yearFirst ?? HEADER_RE.exec(line)?.groups;
    if (!groups) return null;
    // WhatsApp writes seconds only between brackets: with a dash, it is a log.
    if (yearFirst && !yearFirst.bracket && yearFirst.second) return null;
    return {
        // Kept as written; which is the day is decided per file, see below.
        day: parseInt(groups.day, 10),
        month: parseInt(groups.month, 10),
        year: parseInt(groups.year, 10),
        hour: parseInt(groups.hour, 10),
        minute: parseInt(groups.minute, 10),
        second: groups.second ? parseInt(groups.second, 10) : 0,
        meridiem: groups.meridiem ? (groups.meridiem.toLowerCase() as 'a' | 'p') : null,
        yearFirst: yearFirst !== undefined,
        rest: groups.rest,
    };
}

/**
 * Which of the two leading numbers is the day.
 *
 * `06/03/2024` is 6 March in most of the world and 3 June in the US, and the
 * file says nothing. So scan every header: a first component above 12 can only
 * be a day, a second component above 12 can only be a month-in-second-position.
 * Ties go to day-first, which is what most WhatsApp installs produce. A date that
 * starts with the year is never ambiguous and has no say here.
 */
export function inferDayFirst(headers: HeaderMatch[]): boolean {
    for (const h of headers) {
        if (h.yearFirst) continue;
        if (h.day > 12) return true;
        if (h.month > 12) return false;
    }
    return true;
}

function toEpochMs(h: HeaderMatch, dayFirst: boolean): number {
    const asNamed = h.yearFirst || dayFirst;
    const day = asNamed ? h.day : h.month;
    const month = asNamed ? h.month : h.day;
    const year = h.year < 100 ? 2000 + h.year : h.year;

    let hour = h.hour;
    if (h.meridiem === 'p' && hour < 12) hour += 12;
    if (h.meridiem === 'a' && hour === 12) hour = 0;

    // Local time: the export carries the phone's wall clock, which is exactly
    // what the rest of the app stores.
    return new Date(year, month - 1, day, hour, h.minute, h.second).getTime();
}

function classify(text: string): { kind: string; mediaKind: MediaKind } {
    if (MEDIA_OMITTED.test(text)) return { kind: 'media', mediaKind: 'other' };
    if (/\(file attached\)|<attached:/i.test(text)) {
        for (const [pattern, mediaKind] of ATTACHMENT_PATTERNS) {
            if (pattern.test(text)) return { kind: 'media', mediaKind };
        }
        return { kind: 'media', mediaKind: 'other' };
    }
    if (/\bhttps?:\/\//i.test(text)) return { kind: 'link', mediaKind: 'none' };
    if (
        /^This message was deleted|^Vous avez supprimé ce message|message was deleted$/i.test(text)
    ) {
        return { kind: 'placeholder', mediaKind: 'none' };
    }
    return { kind: 'text', mediaKind: 'none' };
}

/**
 * What WhatsApp calls an export, around the name of the chat. The words are in
 * the phone's language and only two things hold across them: the name of the app,
 * and what stands before the chat's — "with", or a dash on an iPhone.
 *
 *   WhatsApp Chat with Alice.txt      Discussion WhatsApp avec Alice.txt
 *   WhatsApp Chat - Alice.zip         Chat de WhatsApp con Alice.txt
 */
const TITLE = /^.*?whatsapp.*?(?:\s[-–]\s|\s(?:with|avec|mit|con|com|met|med|ile|z|с)\s)(.+)$/iu;

/** What a browser adds to the second download of the same file: "Alice (1)". */
const COPY = /\s\(\d{1,2}\)$/;

/** The chat named by the title of an export, or null when it is no such title. */
function chatIn(title: string): string | null {
    // macOS writes a file name's accents apart from their letters, the chat's own
    // text does not.
    const name = title.normalize('NFC').replace(/\.(txt|zip)$/i, '');
    return TITLE.exec(name)?.[1].replace(COPY, '').trim() || null;
}

/** The name of the chat, or null when nothing around the file says it. */
function titleOf(entry: ImportEntry): string | null {
    // An iPhone names every chat `_chat.txt`: whose it is, is the zip's name, or
    // the folder's once unzipped.
    const folder = entry.path.split('/').slice(-2, -1)[0] ?? '';
    const base = entry.name.replace(/\.txt$/i, '');
    const around = [folder, entry.archive ?? ''];
    if (!UNNAMED.test(base)) return chatIn(base) ?? base.normalize('NFC');
    for (const name of around) {
        const chat = chatIn(name);
        if (chat) return chat;
    }
    // Renamed by hand: the name is the owner's own word for it.
    return around.find((name) => name !== '')?.normalize('NFC') ?? null;
}

const UNNAMED = /^_?chat(?: ?\(\d+\)|[ -]\d+)?$/i;

/** A name as it can be compared: a file name loses the signs its system refuses. */
function comparable(name: string): string {
    const bare = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    return bare || name;
}

export function parseWhatsappChat(content: string, entry: ImportEntry): ParsedThreadDraft | null {
    const lines = content.replace(INVISIBLE, '').split(/\r?\n/);

    // Two passes: the first only to settle the date order, since a file's last
    // line can be what disambiguates its first.
    const headers: HeaderMatch[] = [];
    for (const line of lines) {
        const header = matchHeader(line);
        if (header) headers.push(header);
    }
    if (headers.length === 0) return null;
    const dayFirst = inferDayFirst(headers);

    const messages: ParsedMessage[] = [];
    const senders = new Set<string>();

    for (const line of lines) {
        const header = matchHeader(line);

        if (!header) {
            // No timestamp: this is the continuation of the previous message.
            const previous = messages[messages.length - 1];
            if (previous && line !== '') {
                previous.text = `${previous.text}\n${line}`;
            }
            continue;
        }

        const senderMatch = SENDER_RE.exec(header.rest);
        // A header with no "Sender: " is a system notice (encryption note, group
        // creation, someone joining). It belongs to nobody and is dropped.
        if (!senderMatch) continue;

        const sender = senderMatch[1].trim();
        const text = senderMatch[2] ?? '';
        const timestampMs = toEpochMs(header, dayFirst);
        if (!Number.isFinite(timestampMs)) continue;

        senders.add(sender);
        const { kind, mediaKind } = classify(text);
        messages.push({
            sender,
            text,
            timestampMs,
            kind,
            mediaKind,
            // WhatsApp exports carry no reactions at all.
            reactions: [],
            isUnsent: kind === 'placeholder',
        });
    }

    if (messages.length === 0) return null;

    const title = titleOf(entry);
    const named = title === null ? null : comparable(title);
    const titled = [...senders].find((sender) => comparable(sender) === named) ?? null;

    // On an iPhone the notices of a group ("Alice changed the group's icon") are
    // signed with the group's own name: whoever is named after the group is nobody.
    const isGroup = senders.size > 2;
    const spoken = isGroup ? messages.filter(({ sender }) => sender !== titled) : messages;
    if (isGroup && titled !== null) senders.delete(titled);
    const participants = [...senders];

    return {
        network: 'whatsapp',
        // As the chat itself writes it, when it does: this is what tells the other
        // person from the owner (see `ownersOf` in import/buildRows.ts).
        threadName: titled ?? title ?? participants.slice(0, 3).join(', '),
        participants,
        isGroup,
        messages: spoken,
    };
}

export const whatsappTextParser: SourceParser = {
    id: 'whatsapp-text',

    match(entry: ImportEntry, peek: string): number {
        if (!/\.txt$/i.test(entry.name)) return 0;
        const clean = peek.replace(INVISIBLE, '');
        const lines = clean.split(/\r?\n/).slice(0, 40);
        const headers = lines.map(matchHeader).filter((header) => header !== null);
        const headerCount = headers.length;
        if (headerCount === 0) return 0;

        // Logs and journals start their lines with the year too. Unless the file
        // is named like an export, someone has to be speaking in it.
        const named = /whatsapp|^_?chat\b/i.test(entry.name);
        if (!named && headers.every((h) => h.yearFirst && !SENDER_RE.test(h.rest))) return 0;

        // A transcript is mostly headers; a prose file that happens to open with
        // a date is not.
        let score = 0.5 + Math.min(0.3, (headerCount / Math.max(1, lines.length)) * 0.4);
        if (/^_?chat\.txt$|whatsapp/i.test(entry.name)) score += 0.15;
        return Math.min(1, score);
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const threads: ParsedThreadDraft[] = [];
        for (const entry of entries) {
            try {
                const thread = parseWhatsappChat(await entry.text(), entry);
                if (thread) threads.push(thread);
            } catch {
                // A single unreadable transcript shouldn't sink the import.
            }
        }
        return { threads };
    },
};
