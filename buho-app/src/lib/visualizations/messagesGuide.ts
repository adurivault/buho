import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type {
    ChatCount,
    ChatsSummary,
    DayMessage,
    GapBin,
    ReactionCount,
} from '#lib/data/queries/messagesGuideQueries.ts';
import { annotate, jsonLines, type RecordLine } from './jsonListing';
import { percent } from '#lib/utils/format.ts';

/**
 * What the messages guides work out before drawing, as plain functions over
 * plain rows, so each figure their prose quotes can be tested.
 */

/** As many characters of a message as a listing or a tooltip shows. */
const EXCERPT = 60;

/** A text cut to `length` characters, with an ellipsis when it was longer. */
export function excerpt(text: string, length = EXCERPT): string {
    const flat = text.trim();
    return flat.length > length ? `${flat.slice(0, length - 1).trimEnd()}…` : flat;
}

/* --- the file ------------------------------------------------------------------ */

/**
 * A few minutes of a chat, as an Android phone exports it without media: a
 * notice, a message on two lines, a photo left out, a link and a deleted
 * message. Invented, and read by the parser in the tests.
 */
const EXAMPLE_CHAT_LINES: { line: string; note: string; muted?: boolean }[] = [
    {
        line: '01/03/2024, 14:32 - Messages and calls are end-to-end encrypted.',
        note: 'A notice from WhatsApp, not a message',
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

export const chatListing: RecordLine[] = EXAMPLE_CHAT_LINES.map(({ line, note, muted }) => ({
    value: line,
    tone: 'plain',
    note,
    muted,
}));

/**
 * One message of a Messenger or Instagram chat as the JSON file spells it:
 * the text and the reaction garbled the way Meta writes every accent and
 * emoji, é as \u00c3\u00a9. Invented.
 */
export const metaListing: RecordLine[] = [
    { indent: 0, value: '{' },
    {
        indent: 1,
        key: 'sender_name',
        value: '"Sam Sample"',
        tone: 'string',
        comma: true,
        note: 'Who wrote it, by display name',
    },
    {
        indent: 1,
        key: 'timestamp_ms',
        value: '1709302500000',
        tone: 'number',
        comma: true,
        note: 'When, in milliseconds since 1970',
    },
    {
        indent: 1,
        key: 'content',
        value: '"Coffee at the caf\\u00c3\\u00a9?"',
        tone: 'string',
        comma: true,
        note: '“café”, its é garbled',
    },
    { indent: 1, key: 'reactions', value: '[', note: 'Every reaction…' },
    { indent: 2, value: '{' },
    {
        indent: 3,
        key: 'reaction',
        value: '"\\u00e2\\u009d\\u00a4"',
        tone: 'string',
        comma: true,
        note: '…a ❤, garbled too…',
    },
    { indent: 3, key: 'actor', value: '"Alex Example"', tone: 'string', note: '…and who gave it' },
    { indent: 2, value: '}' },
    { indent: 1, value: ']' },
    { indent: 0, value: '}' },
];

/**
 * One message of Telegram's `result.json`, invented. The text is a list as soon
 * as it has a link or a word in bold, and a plain string otherwise.
 */
const TELEGRAM_MESSAGE = {
    id: 2041,
    type: 'message',
    date: '2024-03-01T15:15:00',
    date_unixtime: '1709302500',
    edited: '2024-03-01T15:15:20',
    from: 'Sam Sample',
    from_id: 'user1000002',
    reply_to_message_id: 2038,
    text: ['Coffee here? ', { type: 'link', text: 'https://example.com/menu' }],
    reactions: [{ type: 'emoji', count: 1, emoji: '❤' }],
};

const TELEGRAM_NOTES: Record<string, string> = {
    id: 'Its number',
    type: 'A call or a new member is “service” instead',
    date: 'When, on the exporting computer’s clock',
    date_unixtime: 'The same instant, in seconds since 1970',
    edited: 'When it was last changed, if it was',
    from: 'Who wrote it, by display name',
    from_id: 'And by number, which never changes',
    reply_to_message_id: 'The message it answers, if it quotes one',
    text: 'A list, as soon as there is a link in it',
    count: 'How many people reacted with this emoji',
};

export const telegramListing: RecordLine[] = annotate(jsonLines(TELEGRAM_MESSAGE), TELEGRAM_NOTES);

/** 1 March 2024, 14:15 UTC, in nanoseconds since 2001: past what a number holds exactly. */
const APPLE_NANOSECONDS = '730995300000000000';

/** One row of Apple's `message` table, the few columns that matter out of some ninety. Invented. */
export function imessageListing(): RecordLine[] {
    const column = (key: string, value: string, note: string): RecordLine => ({
        indent: 1,
        key,
        value,
        tone: 'plain',
        note,
    });
    return [
        { indent: 0, value: 'message', note: 'One row per message' },
        column('ROWID', '48213', 'Its number, in order of arrival'),
        column('text', '', 'Empty more often than not'),
        column('attributedBody', '<176 bytes>', 'The text, with its formatting'),
        column('handle_id', '12', 'The other person: line 12 of another table'),
        column('is_from_me', '0', '1 when you wrote it'),
        column('service', 'iMessage', 'Or SMS, or RCS'),
        column('date', APPLE_NANOSECONDS, 'When, in nanoseconds since 2001, in UTC'),
        column('date_read', '730995420000000000', 'When you read it: two minutes later'),
        column('associated_message_type', '0', '2000 for a ❤, 2001 for a 👍'),
        column('date_retracted', '0', 'When it was unsent, if it was'),
    ];
}

/** Names in a sentence: "Alex", "Alex and Alexandre", "A, B and C". */
export function listNames(names: string[]): string {
    if (names.length <= 1) return names[0] ?? '';
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** What a message holds besides text, in the order a sentence lists it. */
const EXTRAS: Array<{ key: string; one: string; many: string }> = [
    { key: 'photo', one: 'photo', many: 'photos' },
    { key: 'video', one: 'video', many: 'videos' },
    { key: 'voice', one: 'voice message', many: 'voice messages' },
    { key: 'gif', one: 'GIF', many: 'GIFs' },
    { key: 'link', one: 'link', many: 'links' },
    { key: 'other', one: 'file', many: 'files' },
];

/**
 * The attachments and links of an export, as the parts of a sentence: each
 * kind there is, with how many. Before any export, three kinds with no figure,
 * for placeholders to stand in.
 */
export function extraParts(
    summary: ChatsSummary | null
): Array<{ key: string; value: string | null; noun: string }> {
    if (!summary) {
        return EXTRAS.filter((extra) => ['photo', 'voice', 'link'].includes(extra.key)).map(
            (extra) => ({ key: extra.key, value: null, noun: extra.many })
        );
    }
    return EXTRAS.map((extra) => ({
        extra,
        count: extra.key === 'link' ? (summary.kinds.link ?? 0) : (summary.media[extra.key] ?? 0),
    }))
        .filter(({ count }) => count > 0)
        .map(({ extra, count }) => ({
            key: extra.key,
            value: count.toLocaleString(),
            noun: count === 1 ? extra.one : extra.many,
        }));
}

/** The reactions as ranked rows, each against the most used, with the share on the reader's messages. */
export function reactionRows(reactions: ReactionCount[]): RankedRow[] {
    const totals = reactions.map((reaction) => reaction.onYours + reaction.onTheirs);
    const most = Math.max(0, ...totals);
    return reactions.map((reaction, index) => ({
        id: reaction.emoji,
        label: reaction.emoji,
        detail: `${percent(totals[index] > 0 ? reaction.onYours / totals[index] : 0)} on yours`,
        figure: totals[index].toLocaleString(),
        share: most > 0 ? totals[index] / most : 0,
    }));
}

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
 * The first bin where a message opens a new conversation: six hours and up. Kept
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
            detail: bin >= SESSION_BIN ? 'new conversation' : null,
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

/** The chats as ranked rows, each against the busiest, with the reader's share beside it. */
export function chatRows(chats: ChatCount[]): RankedRow[] {
    const most = chats[0]?.messages ?? 0;
    return chats.map((chat) => ({
        id: chat.chat,
        label: chat.chat,
        detail: `${chat.isGroup ? 'group · ' : ''}${percent(chat.messages > 0 ? chat.sent / chat.messages : 0)} yours`,
        figure: chat.messages.toLocaleString(),
        share: most > 0 ? chat.messages / most : 0,
    }));
}
