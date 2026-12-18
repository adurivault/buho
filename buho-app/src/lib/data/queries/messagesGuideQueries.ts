import { query } from '../db';
import type { SqlNumber, SqlText } from './common';

/**
 * The WhatsApp guide's questions about `messages`: what the chat files held,
 * one day of them, one stored row, and the two columns Buho works out from
 * the times alone, the gap before a message and the reply delay.
 *
 * Every query reads the WhatsApp rows only. The guide explains one export, the
 * text file WhatsApp writes, and a Messenger message never went through it.
 * They stay unfiltered otherwise: the guide describes the whole export before
 * anybody starts narrowing it down.
 */

const WHATSAPP = `network = 'whatsapp'`;

/** A reply delay only counts inside a conversation, as everywhere in the module. */
const REPLY = 'reply_delay_seconds IS NOT NULL AND NOT is_session_start';

/**
 * Where the gap histogram cuts, in seconds: a minute, five, half an hour, an
 * hour, six hours (where Buho starts a new conversation), a day, a week.
 */
export const GAP_EDGES = [60, 300, 1_800, 3_600, 21_600, 86_400, 604_800] as const;

/** The bin of a gap, as SQL: how many edges it has reached. */
const gapBinSql = (column: string) =>
    `CASE ${GAP_EDGES.map((edge, index) => `WHEN ${column} < ${edge} THEN ${index}`).join(' ')} ELSE ${GAP_EDGES.length} END`;

export interface ChatsSummary {
    chats: number;
    /** Chats where more than two names write. */
    groups: number;
    messages: number;
    /** Written under the name Buho took for the reader. */
    sent: number;
    days: number;
    firstDate: string | null;
    lastDate: string | null;
    words: number;
    /** Every name that writes, the reader's included. */
    senders: number;
    conversations: number;
    /** By `msg_type`: text, media, link, placeholder. */
    kinds: Record<string, number>;
    /** The names Buho took for the reader, most messages first. */
    selves: string[];
}

const EMPTY_SUMMARY: ChatsSummary = {
    chats: 0,
    groups: 0,
    messages: 0,
    sent: 0,
    days: 0,
    firstDate: null,
    lastDate: null,
    words: 0,
    senders: 0,
    conversations: 0,
    kinds: {},
    selves: [],
};

/** What the chat files added up to. */
export async function getChatsSummary(): Promise<ChatsSummary> {
    const totals = `
        SELECT
            CAST(COUNT(DISTINCT thread) AS INTEGER) AS chats,
            CAST(COUNT(DISTINCT thread) FILTER (WHERE is_group) AS INTEGER) AS groups,
            CAST(COUNT(*) AS INTEGER) AS messages,
            CAST(COUNT(*) FILTER (WHERE direction = 'sent') AS INTEGER) AS sent,
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COALESCE(SUM(word_count), 0) AS BIGINT) AS words,
            CAST(COUNT(DISTINCT sender) AS INTEGER) AS senders,
            CAST(COUNT(*) FILTER (WHERE is_session_start) AS INTEGER) AS conversations
        FROM messages
        WHERE ${WHATSAPP}
    `;
    const kinds = `
        SELECT COALESCE(NULLIF(msg_type, ''), 'text') AS kind, CAST(COUNT(*) AS INTEGER) AS messages
        FROM messages
        WHERE ${WHATSAPP}
        GROUP BY 1
    `;
    const selves = `
        SELECT sender
        FROM messages
        WHERE ${WHATSAPP} AND direction = 'sent'
        GROUP BY sender
        ORDER BY COUNT(*) DESC, sender
    `;
    try {
        const [[row], kindRows, selfRows] = await Promise.all([
            query<{
                chats: SqlNumber;
                groups: SqlNumber;
                messages: SqlNumber;
                sent: SqlNumber;
                days: SqlNumber;
                firstDate: SqlText;
                lastDate: SqlText;
                words: SqlNumber;
                senders: SqlNumber;
                conversations: SqlNumber;
            }>(totals),
            query<{ kind: SqlText; messages: SqlNumber }>(kinds),
            query<{ sender: SqlText }>(selves),
        ]);
        if (!row) return EMPTY_SUMMARY;
        return {
            chats: Number(row.chats ?? 0),
            groups: Number(row.groups ?? 0),
            messages: Number(row.messages ?? 0),
            sent: Number(row.sent ?? 0),
            days: Number(row.days ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            words: Number(row.words ?? 0),
            senders: Number(row.senders ?? 0),
            conversations: Number(row.conversations ?? 0),
            kinds: Object.fromEntries(
                kindRows.map((kind) => [kind.kind ?? 'text', Number(kind.messages ?? 0)])
            ),
            selves: selfRows.flatMap((self) => (self.sender ? [self.sender] : [])),
        };
    } catch (error) {
        console.error('Error fetching the WhatsApp summary:', error);
        return EMPTY_SUMMARY;
    }
}

export interface ChatDay {
    /** `YYYY-MM-DD`. */
    date: string;
    messages: number;
}

/** Messages per day, for the day picker and the year strips. */
export async function getChatDays(): Promise<ChatDay[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(COUNT(*) AS INTEGER) AS messages
        FROM messages
        WHERE ${WHATSAPP} AND date IS NOT NULL
        GROUP BY date
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; messages: SqlNumber }>(sql);
        return rows.map((row) => ({ date: row.date, messages: Number(row.messages ?? 0) }));
    } catch (error) {
        console.error('Error fetching the WhatsApp days:', error);
        return [];
    }
}

export interface DayMessage {
    /** The row's key, to read it whole with {@link getStoredMessage}. */
    msgIndex: number;
    /** Local wall-clock time, `YYYY-MM-DD HH:MM:SS`. */
    at: string;
    /** Minutes after midnight. */
    minute: number;
    chat: string;
    isGroup: boolean;
    sender: string;
    direction: 'sent' | 'received';
    kind: string;
    mediaKind: string;
    text: string;
}

/** One day's messages, every chat at once, in the order they were sent. */
export async function getDayMessages(date: string): Promise<DayMessage[]> {
    const sql = `
        SELECT
            msg_index,
            CAST(timestamp AS VARCHAR) AS at,
            CAST(hour(timestamp) * 60 + minute(timestamp) + second(timestamp) / 60.0 AS DOUBLE)
                AS minute,
            thread AS chat,
            COALESCE(is_group, FALSE) AS is_group,
            sender,
            direction,
            COALESCE(NULLIF(msg_type, ''), 'text') AS kind,
            COALESCE(NULLIF(media_kind, ''), 'none') AS media_kind,
            COALESCE(text, '') AS text
        FROM messages
        WHERE ${WHATSAPP} AND date = CAST(? AS DATE)
        ORDER BY timestamp, msg_index
    `;
    try {
        const rows = await query<{
            msgIndex: SqlNumber;
            at: string;
            minute: SqlNumber;
            chat: SqlText;
            isGroup: boolean | null;
            sender: SqlText;
            direction: SqlText;
            kind: SqlText;
            mediaKind: SqlText;
            text: SqlText;
        }>(sql, [date]);
        return rows.map((row) => ({
            msgIndex: Number(row.msgIndex ?? 0),
            at: row.at,
            minute: Number(row.minute ?? 0),
            chat: row.chat ?? '',
            isGroup: Boolean(row.isGroup),
            sender: row.sender ?? '',
            direction: row.direction === 'sent' ? 'sent' : 'received',
            kind: row.kind ?? 'text',
            mediaKind: row.mediaKind ?? 'none',
            text: row.text ?? '',
        }));
    } catch (error) {
        console.error('Error fetching the day of messages:', error);
        return [];
    }
}

/** One stored row, in the columns the guide shows. */
export interface StoredMessage {
    thread: string;
    contact: string;
    isGroup: boolean;
    sender: string;
    direction: 'sent' | 'received';
    timestamp: string;
    msgType: string;
    mediaKind: string;
    text: string;
    gapSeconds: number | null;
    replyDelaySeconds: number | null;
    isSessionStart: boolean;
}

/** The WhatsApp row with this key, or null. */
export async function getStoredMessage(msgIndex: number): Promise<StoredMessage | null> {
    const sql = `
        SELECT
            thread,
            contact,
            COALESCE(is_group, FALSE) AS is_group,
            sender,
            direction,
            CAST(timestamp AS VARCHAR) AS timestamp,
            COALESCE(NULLIF(msg_type, ''), 'text') AS msg_type,
            COALESCE(NULLIF(media_kind, ''), 'none') AS media_kind,
            COALESCE(text, '') AS text,
            gap_seconds,
            reply_delay_seconds,
            COALESCE(is_session_start, FALSE) AS is_session_start
        FROM messages
        WHERE ${WHATSAPP} AND msg_index = ?
        LIMIT 1
    `;
    try {
        const [row] = await query<{
            thread: SqlText;
            contact: SqlText;
            isGroup: boolean | null;
            sender: SqlText;
            direction: SqlText;
            timestamp: string;
            msgType: SqlText;
            mediaKind: SqlText;
            text: SqlText;
            gapSeconds: SqlNumber;
            replyDelaySeconds: SqlNumber;
            isSessionStart: boolean | null;
        }>(sql, [msgIndex]);
        if (!row) return null;
        return {
            thread: row.thread ?? '',
            contact: row.contact ?? '',
            isGroup: Boolean(row.isGroup),
            sender: row.sender ?? '',
            direction: row.direction === 'sent' ? 'sent' : 'received',
            timestamp: row.timestamp,
            msgType: row.msgType ?? 'text',
            mediaKind: row.mediaKind ?? 'none',
            text: row.text ?? '',
            gapSeconds: row.gapSeconds == null ? null : Number(row.gapSeconds),
            replyDelaySeconds: row.replyDelaySeconds == null ? null : Number(row.replyDelaySeconds),
            isSessionStart: Boolean(row.isSessionStart),
        };
    } catch (error) {
        console.error('Error fetching the stored message:', error);
        return null;
    }
}

export interface ChatPoint {
    /** The day, epoch milliseconds at midnight UTC. */
    x: number;
    /** Fractional hour of the day. */
    y: number;
    matched: true;
    metadata: Record<string, unknown>;
}

/** Every message as a dot, by day and time of day. */
export async function getChatPoints(): Promise<ChatPoint[]> {
    const sql = `
        SELECT
            CAST(epoch(DATE(timestamp)) * 1000 AS BIGINT) AS x,
            CAST(hour(timestamp) + minute(timestamp) / 60.0 + second(timestamp) / 3600.0 AS DOUBLE)
                AS y,
            CAST(timestamp AS VARCHAR) AS sent_at,
            thread AS chat,
            sender,
            COALESCE(NULLIF(msg_type, ''), 'text') AS kind,
            LEFT(COALESCE(text, ''), 120) AS text
        FROM messages
        WHERE ${WHATSAPP} AND timestamp IS NOT NULL
        ORDER BY timestamp
    `;
    try {
        const rows = await query<{
            x: SqlNumber;
            y: SqlNumber;
            sentAt: string;
            chat: SqlText;
            sender: SqlText;
            kind: SqlText;
            text: SqlText;
        }>(sql);
        return rows.map((row) => ({
            x: Number(row.x),
            y: Number(row.y),
            matched: true,
            metadata: {
                sentAt: row.sentAt,
                chat: row.chat ?? '',
                sender: row.sender ?? '',
                kind: row.kind ?? 'text',
                text: row.text ?? '',
            },
        }));
    } catch (error) {
        console.error('Error fetching the WhatsApp points:', error);
        return [];
    }
}

export interface GapBin {
    /** Index into {@link GAP_EDGES}: how many edges the gap reached. */
    bin: number;
    messages: number;
}

/**
 * Messages by the silence before them, in the chat they belong to. The first
 * message of each chat has nothing before it and is left out.
 */
export async function getGapBins(): Promise<GapBin[]> {
    const sql = `
        SELECT CAST(${gapBinSql('gap_seconds')} AS INTEGER) AS bin, CAST(COUNT(*) AS INTEGER) AS messages
        FROM messages
        WHERE ${WHATSAPP} AND gap_seconds IS NOT NULL
        GROUP BY 1
        ORDER BY 1
    `;
    try {
        const rows = await query<{ bin: SqlNumber; messages: SqlNumber }>(sql);
        return rows.map((row) => ({ bin: Number(row.bin), messages: Number(row.messages ?? 0) }));
    } catch (error) {
        console.error('Error fetching the gaps between messages:', error);
        return [];
    }
}

export interface ReplyTimes {
    /** By bin of {@link GAP_EDGES}; a reply never reaches the six-hour edge. */
    mine: GapBin[];
    theirs: GapBin[];
    myMedianSeconds: number | null;
    theirMedianSeconds: number | null;
}

/**
 * How long a reply took, on each side, in one-to-one chats only: in a group a
 * change of sender is rarely an answer to you.
 */
export async function getReplyTimes(): Promise<ReplyTimes> {
    const bins = `
        SELECT
            direction,
            CAST(${gapBinSql('reply_delay_seconds')} AS INTEGER) AS bin,
            CAST(COUNT(*) AS INTEGER) AS messages
        FROM messages
        WHERE ${WHATSAPP} AND NOT COALESCE(is_group, FALSE) AND ${REPLY}
        GROUP BY 1, 2
        ORDER BY 2
    `;
    const medians = `
        SELECT
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5) FILTER (WHERE direction = 'sent') AS DOUBLE)
                AS mine,
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5) FILTER (WHERE direction = 'received') AS DOUBLE)
                AS theirs
        FROM messages
        WHERE ${WHATSAPP} AND NOT COALESCE(is_group, FALSE) AND ${REPLY}
    `;
    try {
        const [binRows, [median]] = await Promise.all([
            query<{ direction: SqlText; bin: SqlNumber; messages: SqlNumber }>(bins),
            query<{ mine: SqlNumber; theirs: SqlNumber }>(medians),
        ]);
        const side = (direction: string) =>
            binRows
                .filter((row) => row.direction === direction)
                .map((row) => ({ bin: Number(row.bin), messages: Number(row.messages ?? 0) }));
        return {
            mine: side('sent'),
            theirs: side('received'),
            myMedianSeconds: median?.mine == null ? null : Number(median.mine),
            theirMedianSeconds: median?.theirs == null ? null : Number(median.theirs),
        };
    } catch (error) {
        console.error('Error fetching the reply times:', error);
        return { mine: [], theirs: [], myMedianSeconds: null, theirMedianSeconds: null };
    }
}
