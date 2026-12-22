import type { MediaKind, ParsedMessage, ParsedThreadDraft } from '#lib/types/messages.ts';
import { JsonBytes, type JsonMember } from '../../formats/jsonBytes';
import type { ImportEntry, ParsedRows, SourceParser } from '../types';

/**
 * Telegram Desktop's export (Settings → Advanced → Export Telegram data), in its
 * "Machine-readable JSON" format: one `result.json`, in one of two shapes.
 *
 *   - The whole account: `personal_information` (whose export it is), then
 *     `chats.list` and `left_chats.list`, every chat carrying its messages.
 *   - One chat, exported from that chat's menu: the chat object is the root,
 *     and nothing in it says whose export it is.
 *
 * Media sit in folders next to `result.json` and are never opened.
 *
 * The file is read as bytes and walked one message at a time (`JsonBytes`):
 * Telegram writes a whole account into this single file — no `message_2.json`
 * like Meta — and years of a busy account run past the longest string a tab
 * can build, so `JSON.parse(await entry.text())` is not an option.
 */

/** Telegram's own name for an account that no longer exists; its `from` is null. */
const DELETED_ACCOUNT = 'Deleted Account';

/**
 * Which chats are conversations, by the export's `type`.
 *
 * Kept: one-to-one chats and groups, public groups included — those are only in
 * the export if the user ticked them, and then they want them read.
 *
 * Left out, deliberately:
 *   - channels, public or private: broadcasts, one voice and nobody answering,
 *     so reply times and turn-taking would mean nothing;
 *   - bots: an automated counterpart replying within the second would drag
 *     every reply-time figure towards zero;
 *   - `saved_messages`, `replies`, `verification_codes`: notes to self and
 *     service inboxes, with nobody on the other side.
 *
 * A type this list doesn't name is left out too, rather than guessed at.
 */
const PERSONAL_TYPE = 'personal_chat';
const GROUP_TYPES = new Set(['private_group', 'private_supergroup', 'public_supergroup']);

/** Every chat type an export can carry, kept or not: what routing recognises. */
const CHAT_TYPE_RE =
    /"type"\s*:\s*"(personal_chat|bot_chat|private_group|private_supergroup|public_supergroup|private_channel|public_channel|saved_messages)"/;

/** Root keys of a whole-account export, one of which opens every such file. */
const ACCOUNT_KEY_RE =
    /"(personal_information|profile_pictures|contacts|frequent_contacts|chats|left_chats)"\s*:/;

/** Text entities that are links, which make a message a `link` like Meta's shares. */
const LINK_ENTITIES = new Set(['link', 'text_link']);

/**
 * Attachments, by `media_type`. A photo has none — it is told by its `photo`
 * field — and a plain file neither.
 */
const MEDIA_TYPES: Record<string, MediaKind> = {
    voice_message: 'voice',
    // The round video notes.
    video_message: 'video',
    video_file: 'video',
    animation: 'gif',
    // Meta files stickers as photos too, which keeps the networks comparable.
    sticker: 'photo',
    // Music and recordings sent as files: not voice notes.
    audio_file: 'other',
};

/** Bytes walked between two pauses that let the page repaint. */
const YIELD_EVERY_BYTES = 8 * 1024 * 1024;
const yieldToBrowser = () => new Promise((resolve) => setTimeout(resolve, 0));

interface TelegramTextEntity {
    type?: string;
    text?: string;
}

/** A plain string, or — as soon as anything is bold, a link, a mention — an array mixing strings and entities. */
type TelegramText = string | Array<string | TelegramTextEntity>;

interface TelegramReaction {
    type?: string;
    count?: number;
    emoji?: string;
}

interface TelegramMessage {
    id?: number;
    type?: string;
    /** Wall clock of the machine that made the export, no zone. */
    date?: string;
    /** The instant, in UTC seconds — as a string. Absent from older exports. */
    date_unixtime?: string;
    from?: string | null;
    /** `user123`, `channel456`; a bare number in older exports. */
    from_id?: string | number;
    text?: TelegramText;
    text_entities?: TelegramTextEntity[];
    media_type?: string;
    photo?: string;
    file?: string;
    location_information?: unknown;
    contact_information?: unknown;
    poll?: unknown;
    reactions?: TelegramReaction[];
}

interface TelegramOwner {
    id: string;
    name: string | null;
}

/** One chat as read, before the names are settled across the drop. */
interface TelegramChat {
    /** Type and id: the same chat across several files of one drop. */
    key: string;
    type: string;
    name: string | null;
    /** A personal chat's id is the other side's user id; their `from_id`, then. */
    peerId: string | null;
    /**
     * By Telegram message id, so the same chat exported twice — whole account
     * and on its own, or two dates — merges instead of counting double.
     *
     * Each message's `sender` holds its `from_id` until every file of the drop
     * has been read: only then is it known which id is the owner's, and a name
     * is put in its place (see `toThreads`).
     */
    messages: Map<number, ParsedMessage>;
}

/** What one file yields. Merged into the drop only once the whole file has read cleanly. */
interface FileRead {
    owner: TelegramOwner | null;
    /** `from_id` → display name, first seen wins. */
    names: Map<string, string>;
    chats: TelegramChat[];
}

/** Sync check, so the walk awaits only when it actually pauses. */
function pacer() {
    let last = 0;
    return (offset: number): boolean => {
        if (offset - last < YIELD_EVERY_BYTES) return false;
        last = offset;
        return true;
    };
}

export function flattenText(text: TelegramText | TelegramTextEntity[] | undefined): string {
    if (typeof text === 'string') return text;
    if (!Array.isArray(text)) return '';
    let out = '';
    for (const part of text) out += typeof part === 'string' ? part : (part?.text ?? '');
    return out;
}

function hasLink(text: TelegramText | TelegramTextEntity[] | undefined): boolean {
    if (!Array.isArray(text)) return false;
    return text.some(
        (part) => typeof part === 'object' && part !== null && LINK_ENTITIES.has(part.type ?? '')
    );
}

function classify(raw: TelegramMessage): { kind: string; mediaKind: MediaKind } {
    if (raw.media_type) return { kind: 'media', mediaKind: MEDIA_TYPES[raw.media_type] ?? 'other' };
    // Present even when the export left the file out ("File not included…"):
    // a photo was sent either way.
    if (raw.photo) return { kind: 'media', mediaKind: 'photo' };
    if (raw.file || raw.location_information || raw.contact_information || raw.poll) {
        return { kind: 'media', mediaKind: 'other' };
    }
    if (hasLink(raw.text) || hasLink(raw.text_entities)) return { kind: 'link', mediaKind: 'none' };
    return { kind: 'text', mediaKind: 'none' };
}

/**
 * The instant a message was sent.
 *
 * `date_unixtime` is the instant itself, which `buildRows` renders on the
 * reader's clock as it does every Meta timestamp. Exports older than that field
 * carry only `date`, the exporting machine's wall clock with no zone, read as
 * local time the way WhatsApp's are.
 */
function timestampOf(raw: TelegramMessage): number {
    const unix = Number(raw.date_unixtime);
    if (Number.isFinite(unix) && unix > 0) return unix * 1000;
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(raw.date ?? '');
    if (!m) return NaN;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

function senderIdOf(raw: TelegramMessage): string | null {
    if (typeof raw.from_id === 'string' && raw.from_id) return raw.from_id;
    if (typeof raw.from_id === 'number') return `user${raw.from_id}`;
    return null;
}

/** Telegram counts each reaction once per emoji; Meta lists one per person. Spread back out. */
function reactionsOf(raw: TelegramMessage): string[] {
    const out: string[] = [];
    for (const reaction of raw.reactions ?? []) {
        // Custom and paid reactions carry no emoji to show.
        if (typeof reaction?.emoji !== 'string' || !reaction.emoji) continue;
        const count = typeof reaction.count === 'number' && reaction.count > 0 ? reaction.count : 1;
        for (let i = 0; i < count; i++) out.push(reaction.emoji);
    }
    return out;
}

/**
 * One message, its `sender` still the `from_id`.
 *
 * Service lines are dropped, calls included: joins, pins, title changes and
 * call records are things that happened in the chat, not things anyone wrote.
 * A call would land as an empty message — counted, timed as a reply — and its
 * one real fact, the duration, has no column to go in. WhatsApp's system lines
 * are dropped for the same reason.
 */
function toParsedMessage(raw: TelegramMessage): ParsedMessage | null {
    if (raw.type !== 'message') return null;
    const timestampMs = timestampOf(raw);
    if (!Number.isFinite(timestampMs)) return null;
    const senderId = senderIdOf(raw);
    if (!senderId) return null;

    const { kind, mediaKind } = classify(raw);
    return {
        sender: senderId,
        text: flattenText(raw.text ?? raw.text_entities),
        timestampMs,
        kind,
        mediaKind,
        reactions: reactionsOf(raw),
        // A message deleted in Telegram is gone from the export, not marked.
        isUnsent: false,
    };
}

function ownerOf(info: unknown): TelegramOwner | null {
    if (!info || typeof info !== 'object') return null;
    const { user_id, first_name, last_name } = info as Record<string, unknown>;
    if (typeof user_id !== 'number' && typeof user_id !== 'string') return null;
    const name = [first_name, last_name]
        .filter((part): part is string => typeof part === 'string')
        .join(' ')
        .trim();
    return { id: `user${user_id}`, name: name || null };
}

async function readChat(
    json: JsonBytes,
    members: JsonMember[],
    read: FileRead,
    pause: (offset: number) => boolean
): Promise<void> {
    let name: string | null = null;
    let type = '';
    let id = '';
    let messages: JsonMember | null = null;
    for (const member of members) {
        if (member.key === 'messages') messages = member;
        else if (member.key === 'name') {
            const value = json.parse(member);
            name = typeof value === 'string' && value.trim() ? value.trim() : null;
        } else if (member.key === 'type') type = String(json.parse(member));
        else if (member.key === 'id') id = String(json.parse(member));
    }

    const personal = type === PERSONAL_TYPE;
    // See the note on chat types: channels, bots and notes to self stay out.
    if (!personal && !GROUP_TYPES.has(type)) return;
    if (!messages || !json.isArray(messages.start)) return;

    const chat: TelegramChat = {
        key: `${type}:${id || name}`,
        type,
        name,
        peerId: personal && id ? `user${id}` : null,
        messages: new Map(),
    };

    for (const span of json.elements(messages.start)) {
        if (pause(span.end)) await yieldToBrowser();
        const raw = json.parse<TelegramMessage>(span);
        const message = toParsedMessage(raw);
        if (!message) continue;

        if (!read.names.has(message.sender) && typeof raw.from === 'string' && raw.from.trim()) {
            read.names.set(message.sender, raw.from.trim());
        }
        // A message with no id can't be a duplicate of anything: key it apart.
        const key = typeof raw.id === 'number' ? raw.id : -(chat.messages.size + 1);
        chat.messages.set(key, message);
    }

    read.chats.push(chat);
}

/** Everything one `result.json` holds, in either shape. Null if it is neither. */
export async function readTelegramExport(bytes: Uint8Array): Promise<FileRead | null> {
    const json = new JsonBytes(bytes);
    const root = json.root();
    if (!json.isObject(root)) return null;

    const read: FileRead = { owner: null, names: new Map(), chats: [] };
    const pause = pacer();
    const members = [...json.members(root)];

    // One chat: the root is the chat.
    if (members.some((member) => member.key === 'messages')) {
        await readChat(json, members, read, pause);
        return read;
    }

    for (const member of members) {
        if (member.key === 'personal_information') {
            read.owner = ownerOf(json.parse(member));
            continue;
        }
        // Left chats are history all the same: a group you walked out of is
        // still years of conversation.
        if (member.key !== 'chats' && member.key !== 'left_chats') continue;
        if (!json.isObject(member.start)) continue;
        for (const section of json.members(member.start)) {
            if (section.key !== 'list' || !json.isArray(section.start)) continue;
            for (const chat of json.elements(section.start)) {
                if (!json.isObject(chat.start)) continue;
                await readChat(json, [...json.members(chat.start)], read, pause);
            }
        }
    }
    return read;
}

/** Everything a drop holds, its files merged. */
interface TelegramDrop {
    owner: TelegramOwner | null;
    names: Map<string, string>;
    chats: Map<string, TelegramChat>;
}

function mergeInto(drop: TelegramDrop, read: FileRead): void {
    drop.owner ??= read.owner;
    for (const [id, name] of read.names) {
        if (!drop.names.has(id)) drop.names.set(id, name);
    }
    for (const chat of read.chats) {
        const existing = drop.chats.get(chat.key);
        if (!existing) {
            drop.chats.set(chat.key, chat);
            continue;
        }
        existing.name ??= chat.name;
        for (const [id, message] of chat.messages) {
            if (!existing.messages.has(id)) existing.messages.set(id, message);
        }
    }
}

/**
 * Whose export this is, as a `from_id`.
 *
 * A whole-account export says so outright. A single-chat export doesn't, but a
 * personal chat's id is the other person's: whoever else wrote in it is the
 * owner. Each such chat is a vote, counted only when the other side wrote at
 * least once — that is what shows the id was read right. Groups alone give no
 * answer, and `buildRows` then falls back on its usual vote by participation.
 */
export function settleOwnerId(drop: Pick<TelegramDrop, 'owner' | 'chats'>): string | null {
    if (drop.owner) return drop.owner.id;
    const votes = new Map<string, number>();
    for (const chat of drop.chats.values()) {
        if (!chat.peerId) continue;
        const senders = new Set<string>();
        for (const message of chat.messages.values()) senders.add(message.sender);
        if (!senders.has(chat.peerId)) continue;
        for (const sender of senders) {
            if (sender !== chat.peerId) votes.set(sender, (votes.get(sender) ?? 0) + 1);
        }
    }
    let best: string | null = null;
    let bestVotes = 0;
    for (const [id, count] of votes) {
        if (count > bestVotes) {
            best = id;
            bestVotes = count;
        }
    }
    return best;
}

function toThreads(drop: TelegramDrop): ParsedThreadDraft[] {
    const ownerId = settleOwnerId(drop);
    // The account's own name wins over how its messages spell it: one export,
    // one owner, however their display name changed.
    const ownerName = ownerId ? (drop.owner?.name ?? drop.names.get(ownerId) ?? null) : null;
    const nameOf = (id: string) =>
        id === ownerId && ownerName ? ownerName : (drop.names.get(id) ?? DELETED_ACCOUNT);

    const threads: ParsedThreadDraft[] = [];
    for (const chat of drop.chats.values()) {
        if (chat.messages.size === 0) continue;
        const isGroup = GROUP_TYPES.has(chat.type);

        const messages = [...chat.messages.values()];
        const participants = new Set<string>();
        // The owner is in every chat of their export, whether or not they wrote
        // in it.
        if (ownerName) participants.add(ownerName);
        const peerName = isGroup
            ? null
            : ((chat.peerId && drop.names.get(chat.peerId)) ?? chat.name ?? DELETED_ACCOUNT);
        if (peerName) participants.add(peerName);
        for (const message of messages) {
            message.sender = nameOf(message.sender);
            participants.add(message.sender);
        }

        threads.push({
            network: 'telegram',
            threadName: chat.name ?? peerName ?? DELETED_ACCOUNT,
            participants: [...participants],
            isGroup,
            messages,
            ...(ownerName ? { self: ownerName } : {}),
        });
    }
    return threads;
}

export const telegramJsonParser: SourceParser = {
    id: 'telegram-json',

    match(entry: ImportEntry, peek: string): number {
        if (!/\.json$/i.test(entry.name)) return 0;
        // The name Telegram gives the file, in both shapes.
        const named = /^result\.json$/i.test(entry.name);

        // The whole account opens on a short preamble, then whose it is.
        if (peek.includes('"personal_information"') && peek.includes('"user_id"')) {
            return named ? 1 : 0.9;
        }
        // Same, with "Account information" unticked: only the root keys say so.
        if (named && peek.includes('"about"') && ACCOUNT_KEY_RE.test(peek)) return 0.8;

        // One chat: its head, then messages carrying Telegram's stamps.
        if (CHAT_TYPE_RE.test(peek) && peek.includes('"messages"')) {
            let score = 0.6;
            if (peek.includes('"date_unixtime"') || peek.includes('"from_id"')) score += 0.2;
            if (named) score += 0.2;
            return score;
        }
        return 0;
    },

    async parse(entries: ImportEntry[]): Promise<ParsedRows> {
        const drop: TelegramDrop = { owner: null, names: new Map(), chats: new Map() };
        for (const entry of entries) {
            try {
                const read = await readTelegramExport(await entry.bytes());
                if (read) mergeInto(drop, read);
            } catch {
                // A file that breaks off halfway is skipped whole, as a Meta
                // thread that fails to parse is: half a chat would pass for all
                // of it.
            }
        }
        return { threads: toThreads(drop) };
    },
};
