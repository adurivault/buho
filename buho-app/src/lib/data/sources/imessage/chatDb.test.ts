// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openSqlite } from '../../formats/sqlite';
import { buildMessageRows } from '../../import/buildRows';
import { readDrop, routeEntries } from '../registry';
import type { ParsedThreadDraft } from '#lib/types/messages.ts';
import type { ImportEntry } from '../types';
import { appleDateToMs, mediaKindOf, readChatDb, SELF } from './chatDb';
import { BACKUP_SMS_DB } from './parser';
import { buildChatDb, HANDLES } from './chatDb.testutil';

// The app fetches SQLite's wasm from its own origin; Node reads it off the disk.
vi.mock('sql.js/dist/sql-wasm-browser.wasm?url', () => ({
    default: path.resolve('node_modules/sql.js/dist/sql-wasm.wasm'),
}));

const { db: DB, wal: WAL } = buildChatDb();

async function read(bytes: Uint8Array, wal?: Uint8Array): Promise<ParsedThreadDraft[]> {
    const db = await openSqlite(bytes, wal);
    try {
        return readChatDb(db);
    } finally {
        db.close();
    }
}

let alone: ParsedThreadDraft[];
let withWal: ParsedThreadDraft[];
beforeAll(async () => {
    alone = await read(DB);
    withWal = await read(DB, WAL);
});

const threadsOf = (wal?: Uint8Array) => (wal ? withWal : alone);
const thread = (name: string, wal?: Uint8Array) => {
    const found = threadsOf(wal).find((t) => t.threadName === name);
    if (!found) throw new Error(`no thread "${name}"`);
    return found;
};
const at = (iso: string) => Date.parse(iso);

/** Some other app's SQLite database, with a table of the same name. */
function otherDatabase(): Uint8Array {
    const dir = mkdtempSync(path.join(tmpdir(), 'buho-other-'));
    try {
        const file = path.join(dir, 'notes.db');
        const db = new DatabaseSync(file);
        db.exec("CREATE TABLE message (body TEXT); INSERT INTO message VALUES ('hi');");
        db.close();
        return new Uint8Array(readFileSync(file));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

function entry(filePath: string, bytes: Uint8Array): ImportEntry {
    return {
        path: filePath,
        name: filePath.split('/').pop()!,
        peek: async () => '',
        text: async () => new TextDecoder().decode(bytes),
        bytes: async () => bytes,
    };
}

describe('readChatDb', () => {
    it('finds the four chats as three threads', () => {
        expect(threadsOf().map((t) => [t.threadName, t.isGroup])).toEqual([
            [HANDLES.river, false],
            ['Climbing crew', true],
            [`${HANDLES.jo}, ${HANDLES.sam}`, true],
        ]);
    });

    it('merges a person over iMessage and SMS into one conversation, tapbacks aside', () => {
        const river = thread(HANDLES.river);
        expect(river.participants).toEqual([SELF, HANDLES.river]);
        expect(river.messages.map((m) => [m.sender, m.text, m.timestampMs])).toEqual([
            [HANDLES.river, 'Hey, are you around?', at('2024-03-06T10:00:00Z')],
            [SELF, 'Yes! Coffee at 11?', at('2024-03-06T10:02:00Z')],
            [HANDLES.river, 'Running late, sorry', at('2024-03-06T10:58:00Z')],
            [SELF, '', at('2024-03-10T08:00:00Z')],
        ]);
    });

    it('reads the body out of attributedBody when text is NULL', () => {
        expect(thread(HANDLES.river).messages[1].text).toBe('Yes! Coffee at 11?');
        expect(thread('Climbing crew').messages.at(-1)?.text).toBe('Great, see you there');
    });

    it('folds tapbacks into the reactions of their target, removals included', () => {
        const [hey, yes] = thread(HANDLES.river).messages;
        expect(yes.reactions).toEqual(['👍']);
        // A heart, then taken back.
        expect(hey.reactions).toEqual([]);
        // A custom emoji tapback, from a version that added the column.
        expect(thread('Climbing crew').messages[0].reactions).toEqual(['🧗']);
    });

    it('names a group by its display name, skips its events, and keeps every member', () => {
        const group = thread('Climbing crew');
        expect(group.participants).toEqual([SELF, HANDLES.river, HANDLES.sam, HANDLES.jo]);
        expect(group.messages.map((m) => [m.sender, m.kind, m.mediaKind])).toEqual([
            [HANDLES.sam, 'text', 'none'],
            [SELF, 'text', 'none'],
            [HANDLES.jo, 'media', 'photo'],
            [HANDLES.sam, 'text', 'none'],
        ]);
        // The attachment's placeholder character is not text.
        expect(group.messages[2].text).toBe('');
    });

    it('tells links and voice notes apart', () => {
        const unnamed = thread(`${HANDLES.jo}, ${HANDLES.sam}`);
        expect(unnamed.messages.map((m) => [m.kind, m.mediaKind])).toEqual([
            ['link', 'none'],
            ['media', 'voice'],
        ]);
    });

    it('marks an unsent message as such', () => {
        const unsent = thread(HANDLES.river).messages.at(-1)!;
        expect(unsent).toMatchObject({ kind: 'placeholder', isUnsent: true, text: '' });
    });

    it('states the owner instead of leaving it to be guessed', () => {
        expect(threadsOf().every((t) => t.self === SELF && t.network === 'imessage')).toBe(true);
    });

    it('reads the newest messages out of the -wal', () => {
        const last = (wal?: Uint8Array) => thread(HANDLES.river, wal).messages.at(-1)?.text;
        expect(last()).toBe('');
        expect(last(WAL)).toBe('Still on for tomorrow?');
    });

    it('reads nothing out of a database that is not Messages', async () => {
        expect(await read(otherDatabase())).toEqual([]);
    });
});

describe('appleDateToMs', () => {
    it('reads nanoseconds since 2001, as databases since 2017 store them', () => {
        expect(appleDateToMs(731_412_000_000_000_000)).toBe(at('2024-03-06T10:00:00Z'));
    });

    it('reads seconds since 2001, as older databases store them', () => {
        expect(appleDateToMs(400_000_000)).toBe(at('2013-09-04T15:06:40Z'));
        expect(appleDateToMs(0)).toBe(at('2001-01-01T00:00:00Z'));
    });
});

describe('mediaKindOf', () => {
    it('sorts attachments by MIME type, then by UTI', () => {
        expect(mediaKindOf('image/heic', '')).toBe('photo');
        expect(mediaKindOf('image/gif', '')).toBe('gif');
        expect(mediaKindOf('video/quicktime', '')).toBe('video');
        expect(mediaKindOf('', 'com.apple.coreaudio-format')).toBe('voice');
        expect(mediaKindOf('', 'com.apple.quicktime-movie')).toBe('video');
        expect(mediaKindOf('application/pdf', 'com.adobe.pdf')).toBe('other');
    });
});

describe('imessage parser', () => {
    it('claims the database, its -wal, and the copy in an iPhone backup', async () => {
        const { matched, unmatched } = await routeEntries([
            entry('Messages/chat.db', DB),
            entry('Messages/chat.db-wal', WAL),
            entry(`Backup/3d/${BACKUP_SMS_DB}`, DB),
        ]);
        expect(unmatched).toEqual([]);
        expect([...matched.keys()].map((p) => p.id)).toEqual(['imessage']);
    });

    it('fills the messages dataset from a drop, the -wal applied', async () => {
        const drop = await readDrop([
            entry('Messages/chat.db', DB),
            entry('Messages/chat.db-wal', WAL),
        ]);
        expect(drop.failures).toEqual([]);
        expect(drop.threads.map((t) => [t.network, t.sourceId])).toEqual([
            ['imessage', 'imessage'],
            ['imessage', 'imessage'],
            ['imessage', 'imessage'],
        ]);
        expect(drop.threads[0].messages.at(-1)?.text).toBe('Still on for tomorrow?');

        const rows = buildMessageRows(drop.threads);
        expect(rows.filter((r) => r.direction === 'sent').map((r) => r.text)).toEqual([
            'Yes! Coffee at 11?',
            '',
            'Me!',
        ]);
        expect(new Set(rows.filter((r) => !r.isGroup).map((r) => r.contact))).toEqual(
            new Set([HANDLES.river])
        );
    });

    it("passes over another app's .db, and fails on a chat.db that is not SQLite", async () => {
        const junk = new TextEncoder().encode('not a database at all');
        for (const other of [entry('stuff/cache.db', junk), entry('notes.db', otherDatabase())]) {
            const drop = await readDrop([other]);
            expect(drop.failures).toEqual([]);
            expect(drop.threads).toEqual([]);
        }
        expect((await readDrop([entry('chat.db', junk)])).failures.map((f) => f.parser)).toEqual([
            'imessage',
        ]);
    });
});
