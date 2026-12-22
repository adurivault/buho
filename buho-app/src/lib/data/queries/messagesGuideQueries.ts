import { TIME_POINT_SQL } from './points';
import type { TimePoint } from '#lib/visualizations/constellation.ts';
import { query } from '../db';
import { REACTION_SEPARATOR } from '../import/buildRows';
import { tableWithin, type DateRange, type DayAmount, type WeekHourCell } from './common';

/**
 * The messages guides' questions about `messages`: what the export held, the
 * chats themselves, one day of them, every message by weekday and hour, and
 * the two columns derived from the times alone, the gap before a message and
 * the reply delay.
 *
 * There is one guide per service, and every query reads that service's rows
 * only: each guide explains one export, and a Messenger message never went
 * through WhatsApp's text file. They stay unfiltered otherwise: a guide
 * describes the whole export before anybody starts narrowing it down.
 */

/** The services a guide is written for. */
export type GuideNetwork = 'whatsapp' | 'messenger' | 'instagram';

/** The rows of one service; its name goes in as the query's first value. */
const OF_NETWORK = 'network = ?';

/** A reply delay only counts inside a conversation, as everywhere in the module. */
const REPLY = 'reply_delay_seconds IS NOT NULL AND NOT is_session_start';

/**
 * Where the gap histogram cuts, in seconds: a minute, five, half an hour, an
 * hour, six hours (where a new conversation starts), a day, a week.
 */
export const GAP_EDGES = [60, 300, 1_800, 3_600, 21_600, 86_400, 604_800] as const;

/** The bin of a gap, as SQL: how many edges it has reached. */
const gapBinSql = (column: string) =>
    `CASE ${GAP_EDGES.map((edge, index) => `WHEN ${column} < ${edge} THEN ${index}`).join(' ')} ELSE ${GAP_EDGES.length} END`;

export interface ChatsSummary {
    chats: number;
    /** Chats with more than two people. */
    groups: number;
    messages: number;
    firstDate: string | null;
    lastDate: string | null;
    words: number;
    conversations: number;
    /** Conversations whose first message is the reader's. */
    startedByYou: number;
    /** By `msg_type`: text, media, link, placeholder. */
    kinds: Record<string, number>;
    /** Attachments by `media_kind`: photo, video, voice, gif, other. */
    media: Record<string, number>;
    /** Reactions, all messages together. */
    reactions: number;
    /** Messages with at least one reaction. */
    reacted: number;
    /** Messages unsent by their sender, kept as an empty entry. */
    unsent: number;
    /** The names taken for the reader's own, most messages first. */
    selves: string[];
}

/** What one service's export added up to. */
export async function getChatsSummary(
    network: GuideNetwork,
    dateRange?: DateRange
): Promise<ChatsSummary> {
    const totals = `
        SELECT
            COUNT(DISTINCT thread) AS chats,
            COUNT(DISTINCT thread) FILTER (WHERE is_group) AS groups,
            COUNT(*) AS messages,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COALESCE(SUM(word_count), 0) AS BIGINT) AS words,
            COUNT(*) FILTER (WHERE is_session_start) AS conversations,
            COUNT(*) FILTER (WHERE is_session_start AND direction = 'sent')
                AS started_by_you,
            CAST(COALESCE(SUM(reaction_count), 0) AS INTEGER) AS reactions,
            COUNT(*) FILTER (WHERE reaction_count > 0) AS reacted,
            COUNT(*) FILTER (WHERE is_unsent) AS unsent
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}
    `;
    const kinds = `
        SELECT COALESCE(NULLIF(msg_type, ''), 'text') AS kind, COUNT(*) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}
        GROUP BY 1
    `;
    const media = `
        SELECT media_kind AS kind, COUNT(*) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND media_kind IS NOT NULL AND media_kind NOT IN ('', 'none')
        GROUP BY 1
    `;
    const selves = `
        SELECT sender
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND direction = 'sent'
        GROUP BY sender
        ORDER BY COUNT(*) DESC, sender
    `;
    const [[row], kindRows, mediaRows, selfRows] = await Promise.all([
        query<Omit<ChatsSummary, 'kinds' | 'media' | 'selves'>>(totals, [network]),
        query<{ kind: string | null; messages: number }>(kinds, [network]),
        query<{ kind: string | null; messages: number }>(media, [network]),
        query<{ sender: string | null }>(selves, [network]),
    ]);
    return {
        ...row,
        kinds: Object.fromEntries(kindRows.map((kind) => [kind.kind ?? 'text', kind.messages])),
        media: Object.fromEntries(mediaRows.map((kind) => [kind.kind ?? 'other', kind.messages])),
        selves: selfRows.flatMap((self) => (self.sender ? [self.sender] : [])),
    };
}

export interface ChatCount {
    chat: string;
    isGroup: boolean;
    messages: number;
    /** The reader's own messages among them. */
    sent: number;
}

/** The chats with the most messages, and how many of those were the reader's. */
export async function getChatRanking(
    network: GuideNetwork,
    limit = 8,
    dateRange?: DateRange
): Promise<ChatCount[]> {
    const sql = `
        SELECT
            thread AS chat,
            BOOL_OR(COALESCE(is_group, FALSE)) AS is_group,
            COUNT(*) AS messages,
            COUNT(*) FILTER (WHERE direction = 'sent') AS sent
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}
        GROUP BY thread
        ORDER BY messages DESC, chat
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    const rows = await query<{
        chat: string | null;
        isGroup: boolean | null;
        messages: number;
        sent: number;
    }>(sql, [network]);
    return rows.map((row) => ({
        chat: row.chat ?? '',
        isGroup: Boolean(row.isGroup),
        messages: row.messages,
        sent: row.sent,
    }));
}

/** Messages by weekday and hour: everybody's, the reader's, or the others'. */
export async function getChatWeekHours(
    network: GuideNetwork,
    direction: 'sent' | 'received' | null = null,
    dateRange?: DateRange
): Promise<WeekHourCell[]> {
    const sql = `
        SELECT
            CAST(dayofweek(timestamp) AS INTEGER) AS dow,
            CAST(hour(timestamp) AS INTEGER) AS hour,
            COUNT(*) AS value
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}${direction ? ' AND direction = ?' : ''}
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    return query<WeekHourCell>(sql, direction ? [network, direction] : [network]);
}

/** Messages per day, for the day picker and the year strips. */
export async function getChatDays(network: GuideNetwork): Promise<DayAmount[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, COUNT(*) AS value
        FROM messages
        WHERE ${OF_NETWORK}
        GROUP BY date
        ORDER BY date
    `;
    return query<DayAmount>(sql, [network]);
}

export interface DayMessage {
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
export async function getDayMessages(network: GuideNetwork, date: string): Promise<DayMessage[]> {
    const sql = `
        SELECT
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
        WHERE ${OF_NETWORK} AND date = CAST(? AS DATE)
        ORDER BY timestamp, msg_index
    `;
    const rows = await query<{
        at: string;
        minute: number;
        chat: string | null;
        isGroup: boolean | null;
        sender: string | null;
        direction: string | null;
        kind: string | null;
        mediaKind: string | null;
        text: string | null;
    }>(sql, [network, date]);
    return rows.map((row) => ({
        at: row.at,
        minute: row.minute,
        chat: row.chat ?? '',
        isGroup: Boolean(row.isGroup),
        sender: row.sender ?? '',
        direction: row.direction === 'sent' ? 'sent' : 'received',
        kind: row.kind ?? 'text',
        mediaKind: row.mediaKind ?? 'none',
        text: row.text ?? '',
    }));
}

export interface ChatPoint extends TimePoint {
    chat: string;
    sender: string;
    text: string;
}

/** Every message as a dot, by day and time of day. */
export async function getChatPoints(
    network: GuideNetwork,
    dateRange?: DateRange
): Promise<ChatPoint[]> {
    return query<ChatPoint>(
        `SELECT ${TIME_POINT_SQL}, thread AS chat, sender, LEFT(COALESCE(text, ''), 120) AS text
         FROM ${tableWithin('messages', dateRange)}
         WHERE ${OF_NETWORK}
         ORDER BY timestamp`,
        [network]
    );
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
export async function getGapBins(network: GuideNetwork, dateRange?: DateRange): Promise<GapBin[]> {
    const sql = `
        SELECT CAST(${gapBinSql('gap_seconds')} AS INTEGER) AS bin, COUNT(*) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND gap_seconds IS NOT NULL
        GROUP BY 1
        ORDER BY 1
    `;
    return query<GapBin>(sql, [network]);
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
export async function getReplyTimes(
    network: GuideNetwork,
    dateRange?: DateRange
): Promise<ReplyTimes> {
    const bins = `
        SELECT
            direction,
            CAST(${gapBinSql('reply_delay_seconds')} AS INTEGER) AS bin,
            COUNT(*) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND NOT COALESCE(is_group, FALSE) AND ${REPLY}
        GROUP BY 1, 2
        ORDER BY 2
    `;
    const medians = `
        SELECT
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5) FILTER (WHERE direction = 'sent') AS DOUBLE)
                AS mine,
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5) FILTER (WHERE direction = 'received') AS DOUBLE)
                AS theirs
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND NOT COALESCE(is_group, FALSE) AND ${REPLY}
    `;
    const [binRows, [median]] = await Promise.all([
        query<{ direction: string | null; bin: number; messages: number }>(bins, [network]),
        query<{ mine: number | null; theirs: number | null }>(medians, [network]),
    ]);
    const side = (direction: string) =>
        binRows
            .filter((row) => row.direction === direction)
            .map((row) => ({ bin: row.bin, messages: row.messages }));
    return {
        mine: side('sent'),
        theirs: side('received'),
        myMedianSeconds: median?.mine == null ? null : (median.mine ?? 0),
        theirMedianSeconds: median?.theirs == null ? null : (median.theirs ?? 0),
    };
}

export interface ReactionCount {
    emoji: string;
    /** On the reader's own messages. */
    onYours: number;
    /** On everybody else's. */
    onTheirs: number;
}

/**
 * The reactions used most, split by whose message they went on. The export
 * also names who reacted, but the table keeps only the emoji: on whose
 * message is what it can tell.
 */
export async function getReactionRanking(
    network: GuideNetwork,
    limit = 6,
    dateRange?: DateRange
): Promise<ReactionCount[]> {
    const sql = `
        WITH exploded AS (
            SELECT direction, UNNEST(STRING_SPLIT(reactions, '${REACTION_SEPARATOR}')) AS emoji
            FROM ${tableWithin('messages', dateRange)}
            WHERE ${OF_NETWORK} AND reactions IS NOT NULL AND reactions <> ''
        )
        SELECT
            emoji,
            COUNT(*) FILTER (WHERE direction = 'sent') AS on_yours,
            COUNT(*) FILTER (WHERE direction = 'received') AS on_theirs
        FROM exploded
        WHERE emoji <> ''
        GROUP BY emoji
        ORDER BY COUNT(*) DESC, emoji
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    const rows = await query<{ emoji: string | null; onYours: number; onTheirs: number }>(sql, [
        network,
    ]);
    return rows.map((row) => ({
        emoji: row.emoji ?? '',
        onYours: row.onYours,
        onTheirs: row.onTheirs,
    }));
}
