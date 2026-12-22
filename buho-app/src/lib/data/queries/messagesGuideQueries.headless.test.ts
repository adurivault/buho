// @vitest-environment node
//
// The WhatsApp guide's queries against the real DuckDB engine.
//
// The chats go in through the WhatsApp parser, the row builder and the table's
// own staging spec, so what the guide counts is what an import stores. A
// Messenger thread sits beside them to prove every query reads the WhatsApp
// rows only. Dates are written day first, the way the parser reads them by
// default, and stored as local wall-clock time, so nothing moves with the time
// zone the suite runs in.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { MESSAGES_TABLE } from '../db/messages';
import { buildMessageRows } from '../import/buildRows';
import { parseWhatsappChat } from '../sources/whatsappText/parser';
import type { ImportEntry } from '../sources/types';
import type { ParsedThread } from '#lib/types/messages.ts';
import {
    getChatDays,
    getChatPoints,
    getChatRanking,
    getChatWeekHours,
    getChatsSummary,
    getDayMessages,
    getGapBins,
    getReactionRanking,
    getReplyTimes,
} from './messagesGuideQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

const entry = (name: string, text: string): ImportEntry => ({
    path: name,
    name,
    binary: false,
    peek: async (length) => text.slice(0, length),
    text: async () => text,
    bytes: async () => new TextEncoder().encode(text),
});

/** Sam: a morning exchange, then a reply the next day. Alex is the one exporting. */
const SAM = [
    '01/03/2024, 09:00 - Messages and calls are end-to-end encrypted.',
    '01/03/2024, 09:00 - Sam: Are you free tomorrow?',
    '01/03/2024, 09:02 - Alex: Yes!',
    'Lunch at the usual place?',
    '01/03/2024, 09:02 - Alex: https://example.com/menu',
    '01/03/2024, 09:30 - Sam: <Media omitted>',
    '02/03/2024, 10:00 - Sam: See you there',
    '02/03/2024, 10:05 - Alex: 👍',
].join('\n');

/** A group, where three names write. */
const CLUB = [
    '01/03/2024, 18:00 - Noor: Who is in for Sunday?',
    '01/03/2024, 18:01 - Alex: Me',
    '01/03/2024, 18:03 - Ines: Me too',
    '01/03/2024, 18:10 - Noor: This message was deleted',
].join('\n');

/**
 * A Messenger thread on the same days: none of it may show in the WhatsApp
 * figures, and all of it in Messenger's. A reaction on each side, a photo, and
 * a message unsent.
 */
const MESSENGER: ParsedThread = {
    network: 'messenger',
    sourceId: 'meta-json',
    threadName: 'Jo',
    participants: ['Alex Moreau', 'Jo'],
    isGroup: false,
    messages: [
        {
            sender: 'Alex Moreau',
            kind: 'text',
            mediaKind: 'none',
            reactions: ['❤'],
            isUnsent: false,
        },
        {
            sender: 'Jo',
            kind: 'media',
            mediaKind: 'photo',
            reactions: ['❤', '😆'],
            isUnsent: false,
        },
        {
            sender: 'Alex Moreau',
            kind: 'placeholder',
            mediaKind: 'none',
            reactions: [],
            isUnsent: true,
        },
    ].map((message, index) => ({
        ...message,
        mediaKind: message.mediaKind as 'none' | 'photo',
        text: message.kind === 'text' ? 'hey' : '',
        timestampMs: new Date(2024, 2, 1, 12, index).getTime(),
    })),
};

const literal = (value: unknown) =>
    value === null || value === undefined
        ? 'NULL'
        : typeof value === 'string'
          ? `'${value.replace(/'/g, "''")}'`
          : typeof value === 'boolean'
            ? String(value).toUpperCase()
            : String(value);

beforeAll(async () => {
    ({ db, conn } = await openHeadlessDuckDB());
    runQuery.mockImplementation(headlessQuery(conn));

    const chats = [
        parseWhatsappChat(SAM, entry('WhatsApp Chat with Sam.txt', SAM))!,
        parseWhatsappChat(CLUB, entry('WhatsApp Chat with Climbing club.txt', CLUB))!,
    ].map((thread) => ({ ...thread, sourceId: 'whatsapp-text' }));
    const { rows } = buildMessageRows([...chats, MESSENGER]);

    conn.query(`CREATE TABLE messages (${MESSAGES_TABLE.schema})`);
    const records = rows.map((row) => MESSAGES_TABLE.toRecord(row) as Record<string, unknown>);
    const columns = Object.keys(records[0]);
    conn.query(
        `INSERT INTO messages (${columns.join(', ')}) VALUES ${records
            .map((record) => `(${columns.map((column) => literal(record[column])).join(', ')})`)
            .join(', ')}`
    );
    conn.query('UPDATE messages SET msg_index = rowid');
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

describe('getChatsSummary', () => {
    it('counts the chats, their messages and what kind each is, WhatsApp alone', async () => {
        const summary = await getChatsSummary('whatsapp');
        expect(summary).toMatchObject({
            chats: 2,
            groups: 1,
            messages: 10,
            days: 2,
            spanDays: 2,
            firstDate: '2024-03-01',
            lastDate: '2024-03-02',
            selves: ['Alex'],
        });
        expect(summary.kinds).toEqual({ text: 7, link: 1, media: 1, placeholder: 1 });
        // A text file keeps no reaction; the deleted message is an unsent one.
        expect(summary).toMatchObject({ reactions: 0, reacted: 0, unsent: 1 });
        // A conversation opens each chat, and Sam's opens again the next morning:
        // Sam, Noor and Sam again, never Alex.
        expect(summary.conversations).toBe(3);
        expect(summary.startedByYou).toBe(0);
        expect(summary.words).toBeGreaterThan(0);
    });
});

describe('getChatRanking', () => {
    it('ranks the chats by messages, with the reader’s share', async () => {
        expect(await getChatRanking('whatsapp')).toEqual([
            { chat: 'Sam', isGroup: false, messages: 6, sent: 3 },
            { chat: 'Climbing club', isGroup: true, messages: 4, sent: 1 },
        ]);
    });
});

describe('getChatWeekHours', () => {
    // 1 March 2024 was a Friday, the 2nd a Saturday.
    it('counts every message by weekday and hour', async () => {
        expect(await getChatWeekHours('whatsapp')).toEqual([
            { dow: 5, hour: 9, messages: 4 },
            { dow: 5, hour: 18, messages: 4 },
            { dow: 6, hour: 10, messages: 2 },
        ]);
    });

    it('keeps to one side when asked', async () => {
        expect(await getChatWeekHours('whatsapp', 'sent')).toEqual([
            { dow: 5, hour: 9, messages: 2 },
            { dow: 5, hour: 18, messages: 1 },
            { dow: 6, hour: 10, messages: 1 },
        ]);
    });
});

describe('getChatDays', () => {
    it('counts the messages of each day', async () => {
        expect(await getChatDays('whatsapp')).toEqual([
            { date: '2024-03-01', messages: 8 },
            { date: '2024-03-02', messages: 2 },
        ]);
    });
});

describe('getDayMessages', () => {
    it("lists a day's messages across chats, in order, each with its minute", async () => {
        const day = await getDayMessages('whatsapp', '2024-03-01');
        expect(day.map((message) => `${message.at.slice(11, 16)} ${message.chat}`)).toEqual([
            '09:00 Sam',
            '09:02 Sam',
            '09:02 Sam',
            '09:30 Sam',
            '18:00 Climbing club',
            '18:01 Climbing club',
            '18:03 Climbing club',
            '18:10 Climbing club',
        ]);
        expect(day[1]).toMatchObject({
            minute: 9 * 60 + 2,
            sender: 'Alex',
            direction: 'sent',
            text: 'Yes!\nLunch at the usual place?',
            isGroup: false,
        });
        expect(day[3]).toMatchObject({ kind: 'media', mediaKind: 'other' });
        expect(day[4].isGroup).toBe(true);
    });

    it('binds the date as a value, never as SQL', async () => {
        // DuckDB reads the date the string starts with; spliced into the SQL,
        // the OR would have brought back every day.
        const day = await getDayMessages('whatsapp', "2024-03-01' OR '1'='1");
        expect(day.every((message) => message.at.startsWith('2024-03-01'))).toBe(true);
    });
});

describe('getChatPoints', () => {
    it('places every WhatsApp message by day and hour', async () => {
        const points = await getChatPoints('whatsapp');
        expect(points).toHaveLength(10);
        expect(points[0]).toMatchObject({
            x: Date.UTC(2024, 2, 1),
            y: 9,
            matched: true,
            metadata: { chat: 'Sam', sender: 'Sam', sentAt: '2024-03-01 09:00:00' },
        });
    });
});

describe('getGapBins', () => {
    it('bins the silence before each message, the first of each chat left out', async () => {
        // Sam: 2 min, none, 28 min, a day and a half hour, 5 min. The club: 1, 2 and 7 min.
        expect(await getGapBins('whatsapp')).toEqual([
            { bin: 0, messages: 1 },
            { bin: 1, messages: 3 },
            { bin: 2, messages: 3 },
            { bin: 6, messages: 1 },
        ]);
    });
});

describe('getReplyTimes', () => {
    it('times the replies of one-to-one chats, inside a conversation, on each side', async () => {
        const replies = await getReplyTimes('whatsapp');
        // Alex answers in 2 minutes, then 5; Sam in 28. Sam's message the next
        // morning follows Sam's own, so it answers nothing; the club is a group.
        expect(replies.mine).toEqual([
            { bin: 1, messages: 1 },
            { bin: 2, messages: 1 },
        ]);
        expect(replies.theirs).toEqual([{ bin: 2, messages: 1 }]);
        expect(replies.myMedianSeconds).toBe(210);
        expect(replies.theirMedianSeconds).toBe(28 * 60);
    });
});

describe('one service at a time', () => {
    it('reads Messenger’s rows for Messenger’s guide, and none of WhatsApp’s', async () => {
        const summary = await getChatsSummary('messenger');
        expect(summary).toMatchObject({
            chats: 1,
            groups: 0,
            messages: 3,
            selves: ['Alex Moreau'],
            reactions: 3,
            reacted: 2,
            unsent: 1,
        });
        expect(summary.media).toEqual({ photo: 1 });
        expect(await getChatRanking('messenger')).toEqual([
            { chat: 'Jo', isGroup: false, messages: 3, sent: 2 },
        ]);
        expect(await getChatsSummary('instagram')).toMatchObject({ messages: 0, chats: 0 });
    });

    it('ranks the reactions, split by whose message they went on', async () => {
        expect(await getReactionRanking('messenger')).toEqual([
            { emoji: '❤', onYours: 1, onTheirs: 1 },
            { emoji: '😆', onYours: 0, onTheirs: 1 },
        ]);
        expect(await getReactionRanking('whatsapp')).toEqual([]);
    });
});

describe('a window', () => {
    const range = { startDate: '2024-03-02', endDate: '2024-03-02' };
    const count = (rows: { messages: number }[]) =>
        rows.reduce((sum, row) => sum + row.messages, 0);

    it('narrows every figure to its days', async () => {
        expect(await getChatsSummary('whatsapp', range)).toMatchObject({
            messages: 2,
            days: 1,
            firstDate: '2024-03-02',
            lastDate: '2024-03-02',
        });
        expect(count(await getChatRanking('whatsapp', 8, range))).toBe(2);
        expect(count(await getChatWeekHours('whatsapp', null, range))).toBe(2);
        expect(await getChatPoints('whatsapp', range)).toHaveLength(2);
        expect(count(await getGapBins('whatsapp', range))).toBeLessThanOrEqual(2);
        const replies = await getReplyTimes('whatsapp', range);
        expect(count([...replies.mine, ...replies.theirs])).toBeLessThanOrEqual(2);
        expect(await getReactionRanking('whatsapp', 6, range)).toEqual([]);
    });
});
