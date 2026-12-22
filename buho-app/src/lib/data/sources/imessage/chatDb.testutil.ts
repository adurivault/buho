/**
 * A small, invented Messages database, built by SQLite itself at test time.
 *
 * The export is binary, so like Garmin's `.fit` it ships no fixture file: the
 * bytes are made here, where a reader can see what each row exercises. Every
 * number is a 555 number and every address is at example.com.
 *
 * The schema follows Apple's in shape — column order, defaults, the columns
 * newer versions appended with `ALTER TABLE` — trimmed to what matters.
 *
 * Test-only (Node): nothing in the app imports this.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const encoder = new TextEncoder();

/**
 * An `attributedBody` the way Messages archives one: a typedstream header, the
 * class chain down to the string, its length, its bytes, then attributes.
 */
export function attributedBody(
    text: string,
    className: 'NSString' | 'NSMutableString' = 'NSString'
): Uint8Array {
    const bytes = encoder.encode(text);
    const length =
        bytes.length < 0x80
            ? [bytes.length]
            : bytes.length < 0x10000
              ? [0x81, bytes.length & 0xff, bytes.length >> 8]
              : [0x82, ...[0, 8, 16, 24].map((shift) => (bytes.length >>> shift) & 0xff)];
    const name = encoder.encode(className);
    // prettier-ignore
    return new Uint8Array([
        0x04, 0x0b, ...encoder.encode('streamtyped'), 0x81, 0xe8, 0x03, 0x84, 0x01, 0x40,
        0x84, 0x84, 0x84, 0x12, ...encoder.encode('NSAttributedString'), 0x00,
        0x84, 0x84, 0x08, ...encoder.encode('NSObject'), 0x00, 0x85, 0x92,
        0x84, 0x84, 0x84, name.length, ...name, 0x01, 0x94, 0x84, 0x01, 0x2b,
        ...length, ...bytes,
        // The attribute runs that follow the string: never read.
        0x86, 0x84, 0x02, 0x69, 0x49, 0x01, 0x05, 0x92, 0x84, 0x84, 0x84, 0x0c,
        ...encoder.encode('NSDictionary'), 0x00, 0x94, 0x84, 0x01, 0x69, 0x01, 0x92,
    ]);
}

const SCHEMA = `
    CREATE TABLE handle (ROWID INTEGER PRIMARY KEY AUTOINCREMENT UNIQUE, id TEXT NOT NULL, country TEXT, service TEXT NOT NULL, uncanonicalized_id TEXT, person_centric_id TEXT, UNIQUE (id, service));
    CREATE TABLE chat (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, style INTEGER, state INTEGER, account_id TEXT, properties BLOB, chat_identifier TEXT, service_name TEXT, room_name TEXT, account_login TEXT, is_archived INTEGER DEFAULT 0, last_addressed_handle TEXT, display_name TEXT, group_id TEXT);
    CREATE TABLE message (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, text TEXT, replace INTEGER DEFAULT 0, service_center TEXT, handle_id INTEGER DEFAULT 0, subject TEXT, country TEXT, attributedBody BLOB, version INTEGER DEFAULT 0, type INTEGER DEFAULT 0, service TEXT, account TEXT, error INTEGER DEFAULT 0, date INTEGER, date_read INTEGER, date_delivered INTEGER, is_delivered INTEGER DEFAULT 0, is_from_me INTEGER DEFAULT 0, is_read INTEGER DEFAULT 0, cache_has_attachments INTEGER DEFAULT 0, is_audio_message INTEGER DEFAULT 0, item_type INTEGER DEFAULT 0, group_title TEXT, associated_message_guid TEXT, associated_message_type INTEGER DEFAULT 0, balloon_bundle_id TEXT);
    CREATE TABLE chat_message_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, message_date INTEGER DEFAULT 0, PRIMARY KEY (chat_id, message_id));
    CREATE TABLE chat_handle_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, handle_id INTEGER REFERENCES handle (ROWID) ON DELETE CASCADE, UNIQUE(chat_id, handle_id));
    CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, created_date INTEGER DEFAULT 0, filename TEXT, uti TEXT, mime_type TEXT, transfer_state INTEGER DEFAULT 0, is_outgoing INTEGER DEFAULT 0, total_bytes INTEGER DEFAULT 0);
    CREATE TABLE message_attachment_join (message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, attachment_id INTEGER REFERENCES attachment (ROWID) ON DELETE CASCADE, UNIQUE(message_id, attachment_id));
`;

/** Columns later versions appended: rows written before them stop short. */
const LATER_COLUMNS = `
    ALTER TABLE message ADD COLUMN date_retracted INTEGER DEFAULT 0;
    ALTER TABLE message ADD COLUMN associated_message_emoji TEXT DEFAULT NULL;
`;

export const HANDLES = {
    river: '+15555550101',
    sam: 'sam@example.com',
    jo: '+15555550123',
} as const;

/** Nanoseconds since 2001-01-01 UTC, as modern databases store `date`. */
export function appleNanos(iso: string): bigint {
    return BigInt(Date.parse(iso) - Date.UTC(2001, 0, 1)) * 1_000_000n;
}

interface Row {
    guid: string;
    chat: number;
    handle?: number;
    fromMe?: boolean;
    text?: string | null;
    body?: string;
    at: string;
    service?: string;
    itemType?: number;
    tapback?: { type: number; target: string; emoji?: string };
    attachment?: { mime: string | null; uti: string };
    audio?: boolean;
    retracted?: boolean;
}

/** One-to-one with River over iMessage (chat 1) and SMS (chat 2), two groups. */
// prettier-ignore
const ROWS: Row[] = [
    { guid: 'M-01', chat: 1, handle: 1, text: 'Hey, are you around?', at: '2024-03-06T10:00:00Z' },
    // Ventura and later: the body lives only in attributedBody.
    { guid: 'M-02', chat: 1, handle: 1, fromMe: true, text: null, body: 'Yes! Coffee at 11?', at: '2024-03-06T10:02:00Z' },
    { guid: 'M-03', chat: 1, handle: 1, at: '2024-03-06T10:03:00Z', tapback: { type: 2001, target: 'p:0/M-02' } },
    // A heart, then taken back: nothing is left.
    { guid: 'M-04', chat: 1, handle: 1, fromMe: true, at: '2024-03-06T10:04:00Z', tapback: { type: 2000, target: 'p:0/M-01' } },
    { guid: 'M-05', chat: 1, handle: 1, fromMe: true, at: '2024-03-06T10:05:00Z', tapback: { type: 3000, target: 'p:0/M-01' } },
    // The same person over SMS: another chat, the same conversation.
    { guid: 'M-06', chat: 2, handle: 4, text: 'Running late, sorry', service: 'SMS', at: '2024-03-06T10:58:00Z' },
    // The group, with its name and a member added before anyone spoke.
    { guid: 'M-07', chat: 3, handle: 3, itemType: 1, at: '2024-03-08T17:59:00Z' },
    { guid: 'M-08', chat: 3, handle: 2, text: 'Who is in for Saturday?', at: '2024-03-08T18:00:00Z' },
    { guid: 'M-09', chat: 3, handle: 1, fromMe: true, text: 'Me!', at: '2024-03-08T18:01:00Z' },
    { guid: 'M-10', chat: 3, handle: 3, text: '￼', at: '2024-03-08T18:05:00Z', attachment: { mime: 'image/jpeg', uti: 'public.jpeg' } },
    { guid: 'M-11', chat: 3, handle: 3, at: '2024-03-08T18:06:00Z', tapback: { type: 2006, target: 'p:0/M-08', emoji: '🧗' } },
    { guid: 'M-12', chat: 3, handle: 2, text: null, body: 'Great, see you there', service: 'RCS', at: '2024-03-08T18:07:00Z' },
    // An unnamed group: a link, and a voice note.
    { guid: 'M-13', chat: 4, handle: 2, text: 'Route: https://example.com/route', at: '2024-03-09T09:00:00Z' },
    { guid: 'M-14', chat: 4, handle: 3, text: '￼', audio: true, at: '2024-03-09T09:01:00Z', attachment: { mime: null, uti: 'com.apple.coreaudio-format' } },
    // Unsent: the text is gone and the retraction date set.
    { guid: 'M-15', chat: 1, handle: 1, fromMe: true, text: null, retracted: true, at: '2024-03-10T08:00:00Z' },
];

/** Written after the checkpoint, so it lives in `-wal` only. */
export const WAL_ROW: Row = {
    guid: 'M-16',
    chat: 1,
    handle: 1,
    text: 'Still on for tomorrow?',
    at: '2024-03-11T19:30:00Z',
};

function setUp(db: DatabaseSync): void {
    db.exec(SCHEMA);
    const handle = db.prepare('INSERT INTO handle (ROWID, id, service) VALUES (?, ?, ?)');
    handle.run(1, HANDLES.river, 'iMessage');
    handle.run(2, HANDLES.sam, 'iMessage');
    handle.run(3, HANDLES.jo, 'iMessage');
    handle.run(4, HANDLES.river, 'SMS');

    const chat = db.prepare(
        'INSERT INTO chat (ROWID, guid, style, chat_identifier, service_name, display_name) VALUES (?, ?, ?, ?, ?, ?)'
    );
    chat.run(1, `iMessage;-;${HANDLES.river}`, 45, HANDLES.river, 'iMessage', '');
    chat.run(2, `SMS;-;${HANDLES.river}`, 45, HANDLES.river, 'SMS', null);
    chat.run(
        3,
        'iMessage;+;chat100000000000000001',
        43,
        'chat100000000000000001',
        'iMessage',
        'Climbing crew'
    );
    chat.run(
        4,
        'iMessage;+;chat100000000000000002',
        43,
        'chat100000000000000002',
        'iMessage',
        null
    );

    const member = db.prepare('INSERT INTO chat_handle_join VALUES (?, ?)');
    for (const [chatId, handleId] of [
        [1, 1],
        [2, 4],
        [3, 1],
        [3, 2],
        [3, 3],
        [4, 2],
        [4, 3],
    ]) {
        member.run(chatId, handleId);
    }

    // The first rows predate the appended columns, as old messages do.
    ROWS.slice(0, 5).forEach((row) => insert(db, row, false));
    db.exec(LATER_COLUMNS);
    ROWS.slice(5).forEach((row) => insert(db, row, true));
}

function insert(db: DatabaseSync, row: Row, modern: boolean): void {
    const columns = [
        'guid',
        'text',
        'handle_id',
        'attributedBody',
        'service',
        'date',
        'is_from_me',
        'cache_has_attachments',
        'is_audio_message',
        'item_type',
        'associated_message_guid',
        'associated_message_type',
    ];
    const values: Array<string | number | bigint | Uint8Array | null> = [
        row.guid,
        row.text === undefined ? (row.tapback ? 'Liked “…”' : null) : row.text,
        row.fromMe && row.chat >= 3 ? 0 : (row.handle ?? 0),
        row.body ? attributedBody(row.body) : null,
        row.service ?? 'iMessage',
        appleNanos(row.at),
        row.fromMe ? 1 : 0,
        row.attachment ? 1 : 0,
        row.audio ? 1 : 0,
        row.itemType ?? 0,
        row.tapback?.target ?? null,
        row.tapback?.type ?? 0,
    ];
    if (modern) {
        columns.push('date_retracted', 'associated_message_emoji');
        values.push(row.retracted ? appleNanos(row.at) + 1n : 0, row.tapback?.emoji ?? null);
    }
    const { lastInsertRowid } = db
        .prepare(
            `INSERT INTO message (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
        )
        .run(...values);
    db.prepare('INSERT INTO chat_message_join VALUES (?, ?, ?)').run(
        row.chat,
        lastInsertRowid,
        appleNanos(row.at)
    );

    if (row.attachment) {
        const attachment = db
            .prepare('INSERT INTO attachment (guid, uti, mime_type) VALUES (?, ?, ?)')
            .run(`A-${row.guid}`, row.attachment.uti, row.attachment.mime);
        db.prepare('INSERT INTO message_attachment_join VALUES (?, ?)').run(
            lastInsertRowid,
            attachment.lastInsertRowid
        );
    }
}

/**
 * The invented database, and its `-wal` holding one message more.
 *
 * Copied while the connection is still open and checkpoints are off, which is
 * how a copy taken while Messages runs looks: the newest message is in the log.
 */
export function buildChatDb(): { db: Uint8Array; wal: Uint8Array } {
    const dir = mkdtempSync(path.join(tmpdir(), 'buho-chatdb-'));
    try {
        const file = path.join(dir, 'chat.db');
        const db = new DatabaseSync(file);
        db.exec('PRAGMA journal_mode = WAL');
        db.exec('PRAGMA wal_autocheckpoint = 0');
        setUp(db);
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        insert(db, WAL_ROW, true);
        const copy = {
            db: new Uint8Array(readFileSync(file)),
            wal: new Uint8Array(readFileSync(`${file}-wal`)),
        };
        db.close();
        return copy;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
