import { sqliteRows, type SqliteReader } from '#lib/data/formats/sqlite.ts';
import type { MediaKind, ParsedMessage, ParsedThreadDraft } from '#lib/types/messages.ts';
import { decodeAttributedBody } from './attributedBody';

/**
 * Apple's Messages database — `chat.db` on a Mac, `sms.db` in an iPhone backup,
 * the same schema in both — turned into threads.
 *
 * Every row of `message` is read, whatever carried it: iMessage, SMS and RCS
 * share the table and a conversation moves between them as the other phone
 * changes. They all land as `imessage`, the app the user reads them in; the
 * transport is not kept.
 *
 * There are no names in this file. Contacts live in a separate AddressBook
 * database that is not read, so a correspondent is their phone number or email
 * as Messages stored it, and a group its name when it was given one.
 */

/** The owner's messages, flagged `is_from_me` by the database itself. */
export const SELF = 'Me';

/** Seconds from the Unix epoch to Apple's, 2001-01-01 UTC. */
const APPLE_EPOCH_MS = Date.UTC(2001, 0, 1);

/**
 * `message.date` as epoch milliseconds.
 *
 * Since macOS High Sierra and iOS 11 the column counts nanoseconds since 2001;
 * before, seconds. The magnitude tells them apart: 1e11 seconds would be the
 * year 5170, and 1e11 nanoseconds is under two minutes into 2001.
 */
export function appleDateToMs(value: number): number {
    const seconds = Math.abs(value) >= 1e11 ? value / 1e9 : value;
    return APPLE_EPOCH_MS + Math.round(seconds * 1000);
}

/** `chat.style`: 43 is a group, 45 a one-to-one conversation. */
const STYLE_GROUP = 43;

/**
 * Tapbacks are rows of their own, pointing at the message they react to:
 * 2000–2007 add one, 3000–3007 take the same one back. They are folded into
 * the target's reactions, the way Messenger exports carry them, instead of
 * being counted as messages.
 */
const TAPBACK_EMOJI: Record<number, string> = {
    0: '❤️',
    1: '👍',
    2: '👎',
    3: '😂',
    4: '‼️',
    5: '❓',
};
const TAPBACK_CUSTOM_EMOJI = 6;
const isTapback = (type: number) => type >= 2000 && type < 4000;

/** "p:0/<guid>" or "bp:<guid>": the part of a message a tapback points at. */
const targetGuid = (value: string) => value.replace(/^(?:p:\d+\/|bp:)/, '');

/** U+FFFC stands in the text for each attachment. */
const ATTACHMENT_PLACEHOLDER = /\uFFFC/g;
const LINK = /\bhttps?:\/\//i;

const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const blob = (value: unknown): Uint8Array | null => (value instanceof Uint8Array ? value : null);

/** A table's column names in lower case; none when the database has no such table. */
function columnsOf(db: SqliteReader, table: string): Set<string> {
    const rows = sqliteRows<{ name: string }>(db, 'SELECT name FROM pragma_table_info(?)', [table]);
    return new Set(rows.map(({ name }) => name.toLowerCase()));
}

/**
 * Every row of a table, oldest first, as the asked-for columns; none when the
 * database has no such table.
 *
 * Apple appends columns as its systems go, so one this database is too old to
 * have reads as NULL. The names spliced into the SQL are the ones written in
 * this file, never anything read from the database.
 */
function tableRows<Column extends string>(
    db: SqliteReader,
    table: string,
    columns: readonly Column[]
): Record<Column, unknown>[] {
    const present = columnsOf(db, table);
    if (present.size === 0) return [];
    const selected = columns.map((column) =>
        present.has(column.toLowerCase()) ? `"${column}"` : `NULL AS "${column}"`
    );
    return sqliteRows(db, `SELECT ${selected.join(', ')} FROM ${table} ORDER BY rowid`);
}

/** An attachment's family, from its MIME type or, failing that, its UTI. */
export function mediaKindOf(mime: string, uti: string): MediaKind {
    const type = mime.toLowerCase();
    if (type === 'image/gif') return 'gif';
    if (type.startsWith('image/')) return 'photo';
    if (type.startsWith('video/')) return 'video';
    if (type.startsWith('audio/')) return 'voice';
    const id = uti.toLowerCase();
    if (id.includes('gif')) return 'gif';
    if (/jpeg|png|heic|heif|image/.test(id)) return 'photo';
    if (/movie|video|mpeg-4$/.test(id)) return 'video';
    if (/audio|coreaudio/.test(id)) return 'voice';
    return 'other';
}

interface Chat {
    identifier: string;
    displayName: string;
    isGroup: boolean;
    handles: number[];
}

interface Thread {
    name: string;
    isGroup: boolean;
    participants: Set<string>;
    messages: ParsedMessage[];
}

interface Tapback {
    target: string;
    sender: string;
    type: number;
    emoji: string;
    timestampMs: number;
}

/** True when the database has the tables of a Messages database. */
function isChatDb(db: SqliteReader): boolean {
    return ['message', 'handle', 'chat', 'chat_message_join'].every(
        (table) => columnsOf(db, table).size > 0
    );
}

/** Every conversation in a Messages database. */
export function readChatDb(db: SqliteReader): ParsedThreadDraft[] {
    if (!isChatDb(db)) return [];

    const handles = new Map<number, string>();
    for (const { ROWID, id } of tableRows(db, 'handle', ['ROWID', 'id'])) {
        handles.set(num(ROWID), str(id));
    }

    const chats = new Map<number, Chat>();
    for (const chat of tableRows(db, 'chat', [
        'ROWID',
        'chat_identifier',
        'display_name',
        'style',
    ])) {
        chats.set(num(chat.ROWID), {
            // Never empty in practice; the fallback keeps two such chats apart.
            identifier: str(chat.chat_identifier) || `chat ${num(chat.ROWID)}`,
            displayName: str(chat.display_name).trim(),
            isGroup: num(chat.style) === STYLE_GROUP,
            handles: [],
        });
    }
    for (const member of tableRows(db, 'chat_handle_join', ['chat_id', 'handle_id'])) {
        chats.get(num(member.chat_id))?.handles.push(num(member.handle_id));
    }

    const chatOfMessage = new Map<number, number>();
    for (const join of tableRows(db, 'chat_message_join', ['chat_id', 'message_id'])) {
        const message = num(join.message_id);
        if (!chatOfMessage.has(message)) chatOfMessage.set(message, num(join.chat_id));
    }

    const mediaOfMessage = readAttachments(db);

    const threads = new Map<string, Thread>();
    const byGuid = new Map<string, ParsedMessage>();
    const tapbacks: Tapback[] = [];

    for (const row of tableRows(db, 'message', [
        'ROWID',
        'guid',
        'text',
        'attributedBody',
        'handle_id',
        'is_from_me',
        'date',
        'item_type',
        'associated_message_type',
        'associated_message_guid',
        'associated_message_emoji',
        'cache_has_attachments',
        'is_audio_message',
        'date_retracted',
    ])) {
        const rowid = num(row.ROWID);
        const handleId = num(row.handle_id);

        // Group events — someone added, the group renamed — not messages.
        if (num(row.item_type) !== 0) continue;
        if (num(row.date) === 0) continue;
        const timestampMs = appleDateToMs(num(row.date));
        const sender = num(row.is_from_me) ? SELF : handles.get(handleId);
        if (!sender) continue;

        const type = num(row.associated_message_type);
        if (isTapback(type)) {
            const kind = type % 1000;
            const emoji =
                kind === TAPBACK_CUSTOM_EMOJI
                    ? str(row.associated_message_emoji)
                    : (TAPBACK_EMOJI[kind] ?? '');
            tapbacks.push({
                target: targetGuid(str(row.associated_message_guid)),
                sender,
                type,
                emoji,
                timestampMs,
            });
            continue;
        }

        const chatId = chatOfMessage.get(rowid);
        const chat = chatId === undefined ? undefined : chats.get(chatId);
        const thread = threadFor(threads, chat, handles, handleId);
        if (!thread) continue;

        const text = (str(row.text) || decodeAttributedBody(blob(row.attributedBody)) || '')
            .replace(ATTACHMENT_PLACEHOLDER, '')
            .trim();
        const isUnsent = num(row.date_retracted) !== 0;
        let mediaKind: MediaKind = num(row.is_audio_message) ? 'voice' : 'none';
        if (mediaKind === 'none' && num(row.cache_has_attachments)) {
            mediaKind = mediaOfMessage.get(rowid) ?? 'other';
        }

        const message: ParsedMessage = {
            sender,
            text,
            timestampMs,
            kind: isUnsent
                ? 'placeholder'
                : mediaKind !== 'none'
                  ? 'media'
                  : LINK.test(text)
                    ? 'link'
                    : 'text',
            mediaKind,
            reactions: [],
            isUnsent,
        };
        thread.participants.add(sender);
        thread.messages.push(message);
        if (row.guid) byGuid.set(str(row.guid), message);
    }

    applyTapbacks(tapbacks, byGuid);

    return [...threads.values()]
        .filter((thread) => thread.messages.length > 0)
        .map((thread) => ({
            network: 'imessage' as const,
            threadName: thread.name,
            participants: [...thread.participants],
            isGroup: thread.isGroup,
            messages: thread.messages,
            self: SELF,
        }));
}

/**
 * The thread a message belongs to, opened on first sight.
 *
 * Keyed by `chat_identifier`, not by chat: the same person over iMessage and
 * over SMS is two chats sharing one identifier — their number — and one
 * conversation to whoever reads it. A message no chat claims, which old
 * databases have, goes to the one-to-one thread of its handle.
 */
function threadFor(
    threads: Map<string, Thread>,
    chat: Chat | undefined,
    handles: Map<number, string>,
    handleId: number
): Thread | null {
    const orphan = handles.get(handleId);
    const key = chat ? chat.identifier : orphan;
    if (!key) return null;

    const existing = threads.get(key);
    if (existing) return existing;

    const members = chat
        ? chat.handles.map((id) => handles.get(id)).filter((id): id is string => !!id)
        : [key];
    const isGroup = chat ? chat.isGroup || members.length > 1 : false;
    const thread: Thread = {
        name: isGroup ? chat?.displayName || groupName(members, key) : key,
        isGroup,
        participants: new Set([SELF, ...members]),
        messages: [],
    };
    threads.set(key, thread);
    return thread;
}

/** An unnamed group goes by its members, as Messages lists it. */
function groupName(members: string[], fallback: string): string {
    if (members.length === 0) return fallback;
    const sorted = [...members].sort();
    const shown = sorted.slice(0, 3).join(', ');
    return sorted.length > 3 ? `${shown} +${sorted.length - 3}` : shown;
}

/** The kind of each message's first attachment, when the tables are there. */
function readAttachments(db: SqliteReader): Map<number, MediaKind> {
    const kinds = new Map<number, MediaKind>();
    for (const file of tableRows(db, 'attachment', ['ROWID', 'mime_type', 'uti'])) {
        kinds.set(num(file.ROWID), mediaKindOf(str(file.mime_type), str(file.uti)));
    }
    const media = new Map<number, MediaKind>();
    for (const join of tableRows(db, 'message_attachment_join', ['message_id', 'attachment_id'])) {
        const message = num(join.message_id);
        if (!media.has(message)) {
            media.set(message, kinds.get(num(join.attachment_id)) ?? 'other');
        }
    }
    return media;
}

/**
 * Fold tapbacks into the reactions of the messages they point at, in the order
 * they happened: a removal takes back the same tapback by the same person.
 */
function applyTapbacks(tapbacks: Tapback[], byGuid: Map<string, ParsedMessage>): void {
    const current = new Map<ParsedMessage, Map<string, string>>();
    tapbacks.sort((a, b) => a.timestampMs - b.timestampMs);
    for (const tapback of tapbacks) {
        const message = byGuid.get(tapback.target);
        if (!message) continue;
        let reactions = current.get(message);
        if (!reactions) current.set(message, (reactions = new Map()));
        const key = `${tapback.sender}\u0000${tapback.type % 1000}`;
        if (tapback.type >= 3000) reactions.delete(key);
        else if (tapback.emoji) reactions.set(key, tapback.emoji);
    }
    for (const [message, reactions] of current) message.reactions = [...reactions.values()];
}
