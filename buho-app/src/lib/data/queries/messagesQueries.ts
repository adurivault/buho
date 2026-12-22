import { EXPLORER_POINT_SQL, UNSEARCHED_SQL, type ExplorerPoint } from './points';
import { query } from '../db';
import { REACTION_SEPARATOR } from '../import/buildRows';
import { emojiClusters } from '#lib/utils/emoji.ts';
import type { SearchablePoint } from '#lib/explorer/search.ts';

/**
 * A reply delay only counts inside a conversation session: once six hours have
 * passed the exchange has stopped, and the next message opens a new session
 * rather than answering the previous one (see import/buildRows). Every reply-time
 * figure in this module therefore excludes session openers.
 */
const REPLY_CONDITION = 'reply_delay_seconds IS NOT NULL AND NOT is_session_start';

/** Coarse message-length buckets for the explorer pie, short→long. */
const LENGTH_BUCKET_SQL = `
    CASE
        WHEN char_count <= 10 THEN '≤10'
        WHEN char_count <= 40 THEN '11–40'
        WHEN char_count <= 120 THEN '41–120'
        ELSE '120+'
    END
`;

// ---------------------------------------------------------------------------
// Networks
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Macro stats
// ---------------------------------------------------------------------------

export interface MessageMacroStats {
    totalMessages: number;
    sentMessages: number;
    receivedMessages: number;
    contacts: number;
    activeDays: number;
    conversations: number;
    words: number;
    characters: number;
    mediaMessages: number;
    voiceNotes: number;
    reactionsReceived: number;
    reactionsGiven: number;
    /** Median time it takes me to answer, in seconds (null without enough data). */
    myMedianReplySeconds: number | null;
    /** Median time they take to answer me. */
    theirMedianReplySeconds: number | null;
    firstDay: string | null;
    lastDay: string | null;
}

const EMPTY_MACRO_STATS: MessageMacroStats = {
    totalMessages: 0,
    sentMessages: 0,
    receivedMessages: 0,
    contacts: 0,
    activeDays: 0,
    conversations: 0,
    words: 0,
    characters: 0,
    mediaMessages: 0,
    voiceNotes: 0,
    reactionsReceived: 0,
    reactionsGiven: 0,
    myMedianReplySeconds: null,
    theirMedianReplySeconds: null,
    firstDay: null,
    lastDay: null,
};

/**
 * Headline numbers over the whole export.
 *
 * A reaction sitting on a message I sent is one I *received*; the mirror holds
 * for messages I was sent. `conversations` counts distinct (contact, session)
 * pairs — bursts of messages separated by at least six hours of silence.
 */
export async function getMessageMacroStats(): Promise<MessageMacroStats> {
    const sql = `
        SELECT
            COUNT(*) as totalMessages,
            COUNT(*) FILTER (WHERE direction = 'sent') as sentMessages,
            COUNT(*) FILTER (WHERE direction = 'received') as receivedMessages,
            COUNT(DISTINCT contact) as contacts,
            COUNT(DISTINCT date) as activeDays,
            COUNT(DISTINCT (contact || '#' || CAST(session_id AS VARCHAR))) as conversations,
            CAST(COALESCE(SUM(word_count), 0) AS BIGINT) as words,
            CAST(COALESCE(SUM(char_count), 0) AS BIGINT) as characters,
            COUNT(*) FILTER (WHERE media_kind <> 'none') as mediaMessages,
            COUNT(*) FILTER (WHERE media_kind = 'voice') as voiceNotes,
            CAST(COALESCE(SUM(reaction_count) FILTER (WHERE direction = 'sent'), 0) AS BIGINT) as reactionsReceived,
            CAST(COALESCE(SUM(reaction_count) FILTER (WHERE direction = 'received'), 0) AS BIGINT) as reactionsGiven,
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5)
                 FILTER (WHERE direction = 'sent' AND ${REPLY_CONDITION}) AS DOUBLE) as myMedianReplySeconds,
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5)
                 FILTER (WHERE direction = 'received' AND ${REPLY_CONDITION}) AS DOUBLE) as theirMedianReplySeconds,
            CAST(MIN(date) AS VARCHAR) as firstDay,
            CAST(MAX(date) AS VARCHAR) as lastDay
        FROM messages
    `;

    const [row] = await query<MessageMacroStats>(sql);
    if (!row) return EMPTY_MACRO_STATS;
    return row;
}

// ---------------------------------------------------------------------------
// Bar chart race
// ---------------------------------------------------------------------------

export interface MonthlyContactCount {
    month: string; // 'YYYY-MM-DD' (month bucket start)
    name: string; // contact
    messages: number;
}

/**
 * Messages exchanged per contact and per month. Non-cumulative: BarChartRace
 * accumulates them itself.
 */
export async function getMonthlyMessagesByContact(): Promise<MonthlyContactCount[]> {
    const sql = `
        SELECT
            CAST(CAST(DATE_TRUNC('month', timestamp) AS DATE) AS VARCHAR) as month,
            contact as name,
            COUNT(*) as messages
        FROM messages
        GROUP BY month, name
        ORDER BY month ASC, messages DESC, name ASC
    `;

    const result = await query<{ month: string | null; name: string | null; messages: number }>(
        sql
    );
    return result.map((row) => ({
        month: row.month || '',
        name: row.name || 'Unknown',
        messages: row.messages,
    }));
}

// ---------------------------------------------------------------------------
// Per-contact behaviour
// ---------------------------------------------------------------------------

export interface ContactBalance {
    contact: string;
    /** A group thread rather than one person. */
    isGroup: boolean;
    messages: number;
    sent: number;
    received: number;
    myDoubleTexts: number;
    theirDoubleTexts: number;
    sessions: number;
    sessionsIStarted: number;
    firstDay: string;
    lastDay: string;
}

/**
 * Who carries each conversation: volume split by direction, relances on both
 * sides, and who opens the sessions.
 */
export async function getContactBalance(): Promise<ContactBalance[]> {
    const sql = `
        SELECT
            contact,
            COALESCE(BOOL_OR(is_group), FALSE) as isGroup,
            COUNT(*) as messages,
            COUNT(*) FILTER (WHERE direction = 'sent') as sent,
            COUNT(*) FILTER (WHERE direction = 'received') as received,
            COUNT(*) FILTER (WHERE is_double_text AND direction = 'sent') as myDoubleTexts,
            COUNT(*) FILTER (WHERE is_double_text AND direction = 'received') as theirDoubleTexts,
            COUNT(*) FILTER (WHERE is_session_start) as sessions,
            COUNT(*) FILTER (WHERE is_session_start AND direction = 'sent') as sessionsIStarted,
            CAST(MIN(date) AS VARCHAR) as firstDay,
            CAST(MAX(date) AS VARCHAR) as lastDay
        FROM messages
        GROUP BY contact
        ORDER BY messages DESC, contact ASC
    `;

    const result = await query<
        Omit<ContactBalance, 'contact' | 'isGroup' | 'firstDay' | 'lastDay'> & {
            contact: string | null;
            firstDay: string | null;
            lastDay: string | null;
            isGroup: boolean | null;
        }
    >(sql);
    return result.map((row) => ({
        ...row,
        contact: row.contact || 'Unknown',
        isGroup: Boolean(row.isGroup),
        firstDay: row.firstDay || '',
        lastDay: row.lastDay || '',
    }));
}

export interface ContactReplyTimes {
    contact: string;
    /** A group thread rather than one person. */
    isGroup: boolean;
    messages: number;
    myReplies: number;
    theirReplies: number;
    myMedianSeconds: number | null;
    theirMedianSeconds: number | null;
}

/**
 * Median turn-around on each side of a conversation. `minReplies` drops contacts
 * with too few exchanges on either side to mean anything — a single reply would
 * otherwise land as a confident median.
 */
export async function getContactReplyTimes(minReplies = 5): Promise<ContactReplyTimes[]> {
    const sql = `
        SELECT
            contact,
            COALESCE(BOOL_OR(is_group), FALSE) as isGroup,
            COUNT(*) as messages,
            COUNT(*) FILTER (WHERE direction = 'sent' AND ${REPLY_CONDITION}) as myReplies,
            COUNT(*) FILTER (WHERE direction = 'received' AND ${REPLY_CONDITION}) as theirReplies,
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5)
                 FILTER (WHERE direction = 'sent' AND ${REPLY_CONDITION}) AS DOUBLE) as myMedianSeconds,
            CAST(QUANTILE_CONT(reply_delay_seconds, 0.5)
                 FILTER (WHERE direction = 'received' AND ${REPLY_CONDITION}) AS DOUBLE) as theirMedianSeconds
        FROM messages
        GROUP BY contact
        HAVING COUNT(*) FILTER (WHERE direction = 'sent' AND ${REPLY_CONDITION}) >= ${Math.max(1, Math.floor(minReplies))}
           AND COUNT(*) FILTER (WHERE direction = 'received' AND ${REPLY_CONDITION}) >= ${Math.max(1, Math.floor(minReplies))}
        ORDER BY messages DESC
    `;

    const result = await query<
        Omit<ContactReplyTimes, 'contact' | 'isGroup'> & {
            contact: string | null;
            isGroup: boolean | null;
        }
    >(sql);
    return result.map((row) => ({
        ...row,
        contact: row.contact || 'Unknown',
        isGroup: Boolean(row.isGroup),
    }));
}

/**
 * Monthly volume for the busiest `topN` contacts, zero-filled across the whole
 * export span so the ridgeline draws a continuous baseline per contact.
 */
export async function getMonthlyVolumeForTopContacts(topN = 15): Promise<MonthlyContactCount[]> {
    const limit = Math.max(1, Math.floor(topN));
    const sql = `
        WITH top_contacts AS (
            SELECT contact FROM messages GROUP BY contact ORDER BY COUNT(*) DESC LIMIT ${limit}
        ),
        months AS (
            SELECT UNNEST(GENERATE_SERIES(
                DATE_TRUNC('month', (SELECT MIN(timestamp) FROM messages)),
                DATE_TRUNC('month', (SELECT MAX(timestamp) FROM messages)),
                INTERVAL 1 MONTH
            )) as month_start
        ),
        counts AS (
            SELECT contact, DATE_TRUNC('month', timestamp) as month_start, COUNT(*) as messages
            FROM messages
            WHERE contact IN (SELECT contact FROM top_contacts)
            GROUP BY contact, month_start
        )
        SELECT
            CAST(CAST(m.month_start AS DATE) AS VARCHAR) as month,
            t.contact as name,
            CAST(COALESCE(c.messages, 0) AS BIGINT) as messages
        FROM months m
        CROSS JOIN top_contacts t
        LEFT JOIN counts c ON c.contact = t.contact AND c.month_start = m.month_start
        ORDER BY name ASC, month ASC
    `;

    const result = await query<{ month: string | null; name: string | null; messages: number }>(
        sql
    );
    return result.map((row) => ({
        month: row.month || '',
        name: row.name || 'Unknown',
        messages: row.messages,
    }));
}

// ---------------------------------------------------------------------------
// Reactions
// ---------------------------------------------------------------------------

export interface ReactionCount {
    emoji: string;
    /** Reactions I received (they reacted to a message I sent). */
    received: number;
    /** Reactions I gave (I reacted to a message they sent). */
    given: number;
}

/**
 * Reaction emojis, split by who they came from. The parser stores them joined by
 * {@link REACTION_SEPARATOR}, so one row per emoji comes back from an UNNEST.
 */
export async function getReactionBreakdown(): Promise<ReactionCount[]> {
    const sql = `
        WITH exploded AS (
            SELECT direction, UNNEST(STRING_SPLIT(reactions, '${REACTION_SEPARATOR}')) as emoji
            FROM messages
            WHERE reactions IS NOT NULL AND reactions <> ''
        )
        SELECT
            emoji,
            COUNT(*) FILTER (WHERE direction = 'sent') as received,
            COUNT(*) FILTER (WHERE direction = 'received') as given
        FROM exploded
        WHERE emoji <> ''
        GROUP BY emoji
        ORDER BY (COUNT(*)) DESC
    `;

    const result = await query<{ emoji: string | null; received: number; given: number }>(sql);
    return result.map((row) => ({
        emoji: row.emoji || '',
        received: row.received,
        given: row.given,
    }));
}

export interface ContactReactionRate {
    contact: string;
    messagesSent: number;
    reactionsReceived: number;
    /** Reactions received per 100 messages I sent to this contact. */
    ratePer100: number;
}

/** Which contacts actually react to what I send. */
export async function getContactReactionRates(minMessages = 20): Promise<ContactReactionRate[]> {
    const sql = `
        SELECT
            contact,
            COUNT(*) as messagesSent,
            CAST(COALESCE(SUM(reaction_count), 0) AS BIGINT) as reactionsReceived
        FROM messages
        WHERE direction = 'sent'
        GROUP BY contact
        HAVING COUNT(*) >= ${Math.max(1, Math.floor(minMessages))}
        ORDER BY (CAST(COALESCE(SUM(reaction_count), 0) AS DOUBLE) / COUNT(*)) DESC
    `;

    const result = await query<{
        contact: string | null;
        messagesSent: number;
        reactionsReceived: number;
    }>(sql);
    return result.map((row) => {
        const messagesSent = row.messagesSent;
        const reactionsReceived = row.reactionsReceived;
        return {
            contact: row.contact || 'Unknown',
            messagesSent,
            reactionsReceived,
            ratePer100: messagesSent > 0 ? (reactionsReceived / messagesSent) * 100 : 0,
        };
    });
}

// ---------------------------------------------------------------------------
// Explorer
// ---------------------------------------------------------------------------

/**
 * A constellation point for the messages explorer, plus the normalized dimension
 * fields the pies count and the filters read. x = day epoch (ms), y = fractional hour of day.
 */
export interface MessageBasePoint extends ExplorerPoint, SearchablePoint {
    msgIndex: number;
    fNetwork: string; // messenger | instagram | whatsapp | unknown
    fContact: string;
    fDirection: string; // Sent | Received
    fType: string; // text | media | link | placeholder
    fMediaKind: string; // photo | video | voice | gif | other | none
    fReacted: string; // Reacted | No reaction
    fLength: string; // length bucket
    /** The whole message, '' for one without text. */
    text: string;
    /** The reactions it got, comma-separated. */
    reactions: string;
    words: number;
    chars: number;
    /** Not filter dimensions: the timelines name who writes in a group with them. */
    isGroup: boolean;
    fSender: string;
    /**
     * The emoji typed in this message, extracted once here rather than on
     * demand: the explorer re-tallies the selection on every brush frame, and
     * segmenting the text again each time costs ~50 ms per 40k messages.
     */
    emojis: readonly string[];
}

/**
 * Every point of the explorer, whatever the filters: they are applied in the page.
 */
export async function getMessageBasePoints(): Promise<MessageBasePoint[]> {
    const rows = await query<Omit<MessageBasePoint, 'emojis'>>(`
        SELECT
            msg_index,
            ${EXPLORER_POINT_SQL},
            ${UNSEARCHED_SQL},
            network AS f_network,
            contact AS f_contact,
            sender AS f_sender,
            CASE WHEN direction = 'sent' THEN 'Sent' ELSE 'Received' END AS f_direction,
            msg_type AS f_type,
            media_kind AS f_media_kind,
            CASE WHEN reaction_count > 0 THEN 'Reacted' ELSE 'No reaction' END AS f_reacted,
            ${LENGTH_BUCKET_SQL} AS f_length,
            word_count AS words,
            char_count AS chars,
            is_group,
            COALESCE(text, '') AS text,
            COALESCE(reactions, '') AS reactions
        FROM messages
        ORDER BY timestamp, msg_index
    `);
    return rows.map((row) => ({ ...row, emojis: emojiClusters(row.text) }));
}
