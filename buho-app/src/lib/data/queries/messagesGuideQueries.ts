import { query } from '../db';
import { REACTION_SEPARATOR } from '../import/buildRows';
import { tableWithin, type DateRange, type SqlNumber, type SqlText } from './common';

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
    /** Days with at least one message. */
    days: number;
    /** Days from the first message's to the last's, both counted. */
    spanDays: number;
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

const EMPTY_SUMMARY: ChatsSummary = {
    chats: 0,
    groups: 0,
    messages: 0,
    days: 0,
    spanDays: 0,
    firstDate: null,
    lastDate: null,
    words: 0,
    conversations: 0,
    startedByYou: 0,
    kinds: {},
    media: {},
    reactions: 0,
    reacted: 0,
    unsent: 0,
    selves: [],
};

/** What one service's export added up to. */
export async function getChatsSummary(
    network: GuideNetwork,
    dateRange?: DateRange
): Promise<ChatsSummary> {
    const totals = `
        SELECT
            CAST(COUNT(DISTINCT thread) AS INTEGER) AS chats,
            CAST(COUNT(DISTINCT thread) FILTER (WHERE is_group) AS INTEGER) AS groups,
            CAST(COUNT(*) AS INTEGER) AS messages,
            CAST(COUNT(DISTINCT date) AS INTEGER) AS days,
            CAST(COALESCE(date_diff('day', MIN(date), MAX(date)) + 1, 0) AS INTEGER) AS span_days,
            CAST(MIN(date) AS VARCHAR) AS first_date,
            CAST(MAX(date) AS VARCHAR) AS last_date,
            CAST(COALESCE(SUM(word_count), 0) AS BIGINT) AS words,
            CAST(COUNT(*) FILTER (WHERE is_session_start) AS INTEGER) AS conversations,
            CAST(COUNT(*) FILTER (WHERE is_session_start AND direction = 'sent') AS INTEGER)
                AS started_by_you,
            CAST(COALESCE(SUM(reaction_count), 0) AS INTEGER) AS reactions,
            CAST(COUNT(*) FILTER (WHERE reaction_count > 0) AS INTEGER) AS reacted,
            CAST(COUNT(*) FILTER (WHERE is_unsent) AS INTEGER) AS unsent
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}
    `;
    const kinds = `
        SELECT COALESCE(NULLIF(msg_type, ''), 'text') AS kind, CAST(COUNT(*) AS INTEGER) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}
        GROUP BY 1
    `;
    const media = `
        SELECT media_kind AS kind, CAST(COUNT(*) AS INTEGER) AS messages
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
    try {
        const [[row], kindRows, mediaRows, selfRows] = await Promise.all([
            query<{
                chats: SqlNumber;
                groups: SqlNumber;
                messages: SqlNumber;
                days: SqlNumber;
                spanDays: SqlNumber;
                firstDate: SqlText;
                lastDate: SqlText;
                words: SqlNumber;
                conversations: SqlNumber;
                startedByYou: SqlNumber;
                reactions: SqlNumber;
                reacted: SqlNumber;
                unsent: SqlNumber;
            }>(totals, [network]),
            query<{ kind: SqlText; messages: SqlNumber }>(kinds, [network]),
            query<{ kind: SqlText; messages: SqlNumber }>(media, [network]),
            query<{ sender: SqlText }>(selves, [network]),
        ]);
        if (!row) return EMPTY_SUMMARY;
        return {
            chats: Number(row.chats ?? 0),
            groups: Number(row.groups ?? 0),
            messages: Number(row.messages ?? 0),
            days: Number(row.days ?? 0),
            spanDays: Number(row.spanDays ?? 0),
            firstDate: row.firstDate ?? null,
            lastDate: row.lastDate ?? null,
            words: Number(row.words ?? 0),
            conversations: Number(row.conversations ?? 0),
            startedByYou: Number(row.startedByYou ?? 0),
            kinds: Object.fromEntries(
                kindRows.map((kind) => [kind.kind ?? 'text', Number(kind.messages ?? 0)])
            ),
            media: Object.fromEntries(
                mediaRows.map((kind) => [kind.kind ?? 'other', Number(kind.messages ?? 0)])
            ),
            reactions: Number(row.reactions ?? 0),
            reacted: Number(row.reacted ?? 0),
            unsent: Number(row.unsent ?? 0),
            selves: selfRows.flatMap((self) => (self.sender ? [self.sender] : [])),
        };
    } catch (error) {
        console.error('Error fetching the messages summary:', error);
        return EMPTY_SUMMARY;
    }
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
            CAST(COUNT(*) AS INTEGER) AS messages,
            CAST(COUNT(*) FILTER (WHERE direction = 'sent') AS INTEGER) AS sent
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK}
        GROUP BY thread
        ORDER BY messages DESC, chat
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    try {
        const rows = await query<{
            chat: SqlText;
            isGroup: boolean | null;
            messages: SqlNumber;
            sent: SqlNumber;
        }>(sql, [network]);
        return rows.map((row) => ({
            chat: row.chat ?? '',
            isGroup: Boolean(row.isGroup),
            messages: Number(row.messages ?? 0),
            sent: Number(row.sent ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the chats:', error);
        return [];
    }
}

export interface ChatWeekHour {
    /** 0 is Sunday, as DuckDB's `dayofweek` counts. */
    dow: number;
    hour: number;
    messages: number;
}

/** Messages by weekday and hour: everybody's, the reader's, or the others'. */
export async function getChatWeekHours(
    network: GuideNetwork,
    direction: 'sent' | 'received' | null = null,
    dateRange?: DateRange
): Promise<ChatWeekHour[]> {
    const sql = `
        SELECT
            CAST(dayofweek(timestamp) AS INTEGER) AS dow,
            CAST(hour(timestamp) AS INTEGER) AS hour,
            CAST(COUNT(*) AS INTEGER) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND timestamp IS NOT NULL${direction ? ' AND direction = ?' : ''}
        GROUP BY 1, 2
        ORDER BY 1, 2
    `;
    try {
        const rows = await query<{ dow: SqlNumber; hour: SqlNumber; messages: SqlNumber }>(
            sql,
            direction ? [network, direction] : [network]
        );
        return rows.map((row) => ({
            dow: Number(row.dow),
            hour: Number(row.hour),
            messages: Number(row.messages ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the messages by weekday and hour:', error);
        return [];
    }
}

export interface ChatDay {
    /** `YYYY-MM-DD`. */
    date: string;
    messages: number;
}

/** Messages per day, for the day picker and the year strips. */
export async function getChatDays(network: GuideNetwork): Promise<ChatDay[]> {
    const sql = `
        SELECT CAST(date AS VARCHAR) AS date, CAST(COUNT(*) AS INTEGER) AS messages
        FROM messages
        WHERE ${OF_NETWORK} AND date IS NOT NULL
        GROUP BY date
        ORDER BY date
    `;
    try {
        const rows = await query<{ date: string; messages: SqlNumber }>(sql, [network]);
        return rows.map((row) => ({ date: row.date, messages: Number(row.messages ?? 0) }));
    } catch (error) {
        console.error('Error fetching the days of messages:', error);
        return [];
    }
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
    try {
        const rows = await query<{
            at: string;
            minute: SqlNumber;
            chat: SqlText;
            isGroup: boolean | null;
            sender: SqlText;
            direction: SqlText;
            kind: SqlText;
            mediaKind: SqlText;
            text: SqlText;
        }>(sql, [network, date]);
        return rows.map((row) => ({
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

export interface ChatPoint {
    /** The day, epoch milliseconds at midnight UTC. */
    x: number;
    /** Fractional hour of the day. */
    y: number;
    matched: true;
    metadata: Record<string, unknown>;
}

/** Every message as a dot, by day and time of day. */
export async function getChatPoints(
    network: GuideNetwork,
    dateRange?: DateRange
): Promise<ChatPoint[]> {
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
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND timestamp IS NOT NULL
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
        }>(sql, [network]);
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
        console.error('Error fetching the messages as points:', error);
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
export async function getGapBins(network: GuideNetwork, dateRange?: DateRange): Promise<GapBin[]> {
    const sql = `
        SELECT CAST(${gapBinSql('gap_seconds')} AS INTEGER) AS bin, CAST(COUNT(*) AS INTEGER) AS messages
        FROM ${tableWithin('messages', dateRange)}
        WHERE ${OF_NETWORK} AND gap_seconds IS NOT NULL
        GROUP BY 1
        ORDER BY 1
    `;
    try {
        const rows = await query<{ bin: SqlNumber; messages: SqlNumber }>(sql, [network]);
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
export async function getReplyTimes(
    network: GuideNetwork,
    dateRange?: DateRange
): Promise<ReplyTimes> {
    const bins = `
        SELECT
            direction,
            CAST(${gapBinSql('reply_delay_seconds')} AS INTEGER) AS bin,
            CAST(COUNT(*) AS INTEGER) AS messages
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
    try {
        const [binRows, [median]] = await Promise.all([
            query<{ direction: SqlText; bin: SqlNumber; messages: SqlNumber }>(bins, [network]),
            query<{ mine: SqlNumber; theirs: SqlNumber }>(medians, [network]),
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
            CAST(COUNT(*) FILTER (WHERE direction = 'sent') AS INTEGER) AS on_yours,
            CAST(COUNT(*) FILTER (WHERE direction = 'received') AS INTEGER) AS on_theirs
        FROM exploded
        WHERE emoji <> ''
        GROUP BY emoji
        ORDER BY COUNT(*) DESC, emoji
        LIMIT ${Math.max(1, Math.floor(limit))}
    `;
    try {
        const rows = await query<{ emoji: SqlText; onYours: SqlNumber; onTheirs: SqlNumber }>(sql, [
            network,
        ]);
        return rows.map((row) => ({
            emoji: row.emoji ?? '',
            onYours: Number(row.onYours ?? 0),
            onTheirs: Number(row.onTheirs ?? 0),
        }));
    } catch (error) {
        console.error('Error fetching the reactions:', error);
        return [];
    }
}
