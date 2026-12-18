import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type {
    ChatDay,
    DayMessage,
    GapBin,
    StoredMessage,
} from '#lib/data/queries/messagesGuideQueries.ts';
import type { DayValue } from './d3/yearStrips';
import { jsonScalar, type RecordLine } from './jsonListing';
import { percent } from './listeningGuide';

/**
 * What the WhatsApp guide works out before drawing, as plain functions over
 * plain rows, so each figure its prose quotes can be tested.
 */

/** As many characters of a message as a listing or a tooltip shows. */
const EXCERPT = 60;

/** A text cut to `length` characters, with an ellipsis when it was longer. */
export function excerpt(text: string, length = EXCERPT): string {
    const flat = text.trim();
    return flat.length > length ? `${flat.slice(0, length - 1).trimEnd()}…` : flat;
}

/* --- the files ------------------------------------------------------------- */

/** What an export of a few chats looks like on disk. The names are invented. */
export function filesListing(counts: { chats: number; groups: number } | null): RecordLine[] {
    return [
        {
            value: 'WhatsApp Chat with Sam.txt',
            tone: 'plain',
            note: 'One chat, one text file',
        },
        {
            value: 'WhatsApp Chat with Climbing club.txt',
            tone: 'plain',
            note: 'A group: one file too',
        },
        {
            value: 'WhatsApp Chat - Noor.zip',
            tone: 'plain',
            note: 'From an iPhone, often in a zip',
        },
        { indent: 1, value: '_chat.txt', tone: 'plain', note: 'The same kind of text file' },
        {
            value: '…',
            tone: 'plain',
            note: counts
                ? `${counts.chats.toLocaleString()} ${counts.chats === 1 ? 'chat' : 'chats'}, ${counts.groups.toLocaleString()} of them ${counts.groups === 1 ? 'a group' : 'groups'}`
                : 'As many files as chats exported',
        },
    ];
}

/* --- one line -------------------------------------------------------------- */

/** The same message, as three phones write it. */
export const LINE_GRAMMARS: { line: string; note: string }[] = [
    {
        line: '[01/03/2024, 14:33:05] Sam: Are you free tomorrow?',
        note: 'iPhone: brackets, and seconds',
    },
    {
        line: '01/03/2024, 14:33 - Sam: Are you free tomorrow?',
        note: 'Android: a dash, no seconds',
    },
    {
        line: '3/1/24, 2:33 PM - Sam: Are you free tomorrow?',
        note: 'A US phone: month first, 12-hour clock',
    },
];

export const grammarListing: RecordLine[] = LINE_GRAMMARS.map(({ line, note }) => ({
    value: line,
    tone: 'plain',
    note,
}));

/** Dates that settle the order, and one that does not. */
export const dateListing: RecordLine[] = [
    { value: '01/03/2024', tone: 'plain', note: '1 March, or 3 January?' },
    { value: '14/03/2024', tone: 'plain', note: 'No month 14: day first' },
    { value: '3/14/24', tone: 'plain', note: 'No month 14: month first' },
];

/* --- the other lines -------------------------------------------------------- */

/**
 * A few minutes of a chat, as an Android phone exports it without media: a
 * notice, a message on two lines, a photo left out, a link and a deleted
 * message. Invented, and read by the parser in the tests.
 */
export const EXAMPLE_CHAT_LINES: { line: string; note: string; muted?: boolean }[] = [
    {
        line: '01/03/2024, 14:32 - Messages and calls are end-to-end encrypted.',
        note: 'From WhatsApp, no name: left out',
        muted: true,
    },
    { line: '01/03/2024, 14:33 - Sam: Are you free tomorrow?', note: 'A message' },
    { line: '01/03/2024, 14:35 - Alex: Yes!', note: 'A message on two lines…' },
    { line: 'Lunch at the usual place?', note: '…the second has no date' },
    { line: '01/03/2024, 14:36 - Alex: <Media omitted>', note: 'A photo, left out of the file' },
    { line: '01/03/2024, 14:36 - Alex: https://example.com/menu', note: 'A link' },
    {
        line: '01/03/2024, 14:52 - Sam: This message was deleted',
        note: 'Deleted: the line stays, the text goes',
    },
];

export const EXAMPLE_CHAT = EXAMPLE_CHAT_LINES.map(({ line }) => line).join('\n');

export const chatListing: RecordLine[] = EXAMPLE_CHAT_LINES.map(({ line, note, muted }) => ({
    value: line,
    tone: 'plain',
    note,
    muted,
}));

/* --- one message, as Buho stores it ------------------------------------------ */

/** Alex's two-line answer above, as the import stores it: Alex is the one exporting. */
export const EXAMPLE_MESSAGE: StoredMessage = {
    thread: 'Sam',
    contact: 'Sam',
    isGroup: false,
    sender: 'Alex',
    direction: 'sent',
    timestamp: '2024-03-01 14:35:00',
    msgType: 'text',
    mediaKind: 'none',
    text: 'Yes!\nLunch at the usual place?',
    gapSeconds: 120,
    replyDelaySeconds: 120,
    isSessionStart: false,
};

const KIND_NOTES: Record<string, string> = {
    text: 'Words, nothing else',
    media: 'A photo, a video, a voice note…',
    link: 'A web address in the text',
    placeholder: 'A deleted message',
};

/** A duration in words: "45 seconds", "12 minutes", "3 hours", "2 days". */
export function formatGap(seconds: number): string {
    const unit = (value: number, name: string) => {
        const n = Math.round(value);
        return `${n.toLocaleString()} ${name}${n === 1 ? '' : 's'}`;
    };
    if (seconds < 60) return unit(seconds, 'second');
    if (seconds < 3_600) return unit(seconds / 60, 'minute');
    if (seconds < 86_400) return unit(seconds / 3_600, 'hour');
    return unit(seconds / 86_400, 'day');
}

/** Whole seconds: a line carries no finer time than that, so neither do its gaps. */
const wholeSeconds = (seconds: number | null) => (seconds === null ? null : Math.round(seconds));

/**
 * One stored row, its columns in the order a line gives them: what the line
 * says, then what Buho worked out. The text is cut short so the listing fits.
 */
export function messageListing(row: StoredMessage): RecordLine[] {
    const field = (key: string, value: unknown, note: string): RecordLine => ({
        indent: 1,
        key,
        ...jsonScalar(value),
        comma: true,
        note,
    });
    const cut = excerpt(row.text, 48);
    const lines: RecordLine[] = [
        { value: '{' },
        field('thread', row.thread, 'From the name of the file'),
        field('sender', row.sender, 'The name before the colon'),
        field('timestamp', row.timestamp, 'The date and time, read'),
        field('msg_type', row.msgType, KIND_NOTES[row.msgType] ?? 'What the text looks like'),
        ...(row.msgType === 'media'
            ? [field('media_kind', row.mediaKind, 'From the file name, when there is one')]
            : []),
        field('text', cut, cut === row.text.trim() ? 'Every line of it' : 'Cut short here'),
        field(
            'direction',
            row.direction,
            row.direction === 'sent' ? 'Worked out: this name is you' : 'Worked out: not you'
        ),
        field(
            'gap_seconds',
            wholeSeconds(row.gapSeconds),
            row.gapSeconds === null
                ? 'The first message of the chat'
                : `${formatGap(row.gapSeconds)} after the one before`
        ),
        field(
            'reply_delay_seconds',
            wholeSeconds(row.replyDelaySeconds),
            row.replyDelaySeconds === null
                ? 'Same sender as before: no reply'
                : row.isSessionStart
                  ? 'A new conversation: not a reply'
                  : 'The sender changed: a reply'
        ),
        {
            ...field(
                'is_session_start',
                row.isSessionStart,
                row.isSessionStart ? 'Opens a conversation' : 'Under six hours after the one before'
            ),
            comma: false,
        },
        { value: '}' },
    ];
    return lines;
}

/* --- one day ----------------------------------------------------------------- */

/** A day's messages as ticks: yours in ink, theirs pale. */
export function messageMarks(messages: DayMessage[]): DayMark[] {
    return messages.map((message, index) => ({
        id: String(index),
        start: message.minute,
        title: `${message.at.slice(11, 16)} · ${message.chat}`,
        lines: [message.sender, ...(message.text ? [excerpt(message.text)] : [])],
        faint: message.direction === 'received',
    }));
}

/**
 * The day the guide opens on: a full one, but not the record. The busiest day
 * of a history is usually a one-off; one near the top of the ordinary ones
 * still has plenty to show.
 */
export function focusDay(days: ChatDay[]): string | null {
    if (days.length === 0) return null;
    const ranked = [...days].sort((a, b) => a.messages - b.messages || (a.date < b.date ? -1 : 1));
    return ranked[Math.round(0.85 * (ranked.length - 1))].date;
}

/** The busiest day there is. */
export function busiestDay(days: ChatDay[]): ChatDay | null {
    let best: ChatDay | null = null;
    for (const day of days) if (!best || day.messages > best.messages) best = day;
    return best;
}

export function dailyMessages(days: ChatDay[]): DayValue[] {
    return days.map((day) => ({ date: day.date, value: day.messages }));
}

/* --- gaps and replies ---------------------------------------------------------- */

/** One per bin of the queries' `GAP_EDGES`, and one past the last edge. */
const GAP_LABELS = [
    'under a minute',
    '1 to 5 minutes',
    '5 to 30 minutes',
    '30 minutes to an hour',
    '1 to 6 hours',
    '6 to 24 hours',
    '1 to 7 days',
    'over a week',
];

/**
 * The first bin where Buho starts a new conversation: six hours and up. Kept
 * as a literal so this module needs nothing from the database layer; a test
 * holds it to `GAP_EDGES`.
 */
export const SESSION_BIN = 5;

/**
 * A histogram as ranked rows, in the bins' order, every bin shown even when
 * empty. `bins` sets how many: a reply never reaches the sixth.
 */
export function gapRows(counts: GapBin[], bins = GAP_LABELS.length): RankedRow[] {
    const total = counts.reduce((sum, count) => sum + count.messages, 0);
    return GAP_LABELS.slice(0, bins).map((label, bin) => {
        const messages = counts.find((count) => count.bin === bin)?.messages ?? 0;
        const share = total > 0 ? messages / total : 0;
        return {
            id: String(bin),
            label,
            detail: bin >= SESSION_BIN ? 'is_session_start' : null,
            figure: percent(share),
            share,
        };
    });
}

/** Share of the gaps under five minutes: the back-and-forth of one conversation. */
export function shareUnder(counts: GapBin[], bins: number): number {
    const total = counts.reduce((sum, count) => sum + count.messages, 0);
    if (total === 0) return 0;
    return (
        counts.filter((count) => count.bin < bins).reduce((sum, count) => sum + count.messages, 0) /
        total
    );
}
