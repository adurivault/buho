import { describe, it, expect } from 'vitest';
import { telegramJsonParser, flattenText } from './parser';
import { buildArchiveContext, readDrop } from '../registry';
import { fixtureEntries } from '../fixtures.testutil';
import { buildMessageRows } from '../../import/buildRows';
import type { ImportEntry } from '../types';
import type { ParsedThreadDraft } from '#lib/types/messages.ts';

/** An in-memory entry, standing in for a picked file. */
function entry(path: string, content: string | Uint8Array): ImportEntry {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const text = new TextDecoder().decode(bytes);
    return {
        path,
        name: path.split('/').pop() ?? path,
        peek: async (length) => text.slice(0, length),
        text: async () => text,
        bytes: async () => bytes,
    };
}

async function parse(...entries: ImportEntry[]): Promise<ParsedThreadDraft[]> {
    const { threads = [] } = await telegramJsonParser.parse(entries, buildArchiveContext(entries));
    return threads;
}

const byName = (threads: ParsedThreadDraft[], name: string) => {
    const thread = threads.find((t) => t.threadName === name);
    expect(thread, `no thread "${name}"`).toBeDefined();
    return thread!;
};

/** The full-account fixture alone. */
const fullExport = () =>
    fixtureEntries('telegramJson').filter((e) => e.path.startsWith('DataExport_'));
/** The single-chat fixture alone. */
const chatExport = () =>
    fixtureEntries('telegramJson').filter((e) => e.path.startsWith('ChatExport_'));

let nextId = 1;
function message(from: string | null, fromId: string | number, unix: number, text: unknown = 'hi') {
    return {
        id: nextId++,
        type: 'message',
        date: '2024-01-01T00:00:00',
        date_unixtime: String(unix),
        from,
        from_id: fromId,
        text,
    };
}

describe('telegramJsonParser.match', () => {
    it('claims both shapes of result.json', async () => {
        const [full] = fullExport();
        const [chat] = chatExport();
        expect(telegramJsonParser.match(full, await full.peek(2048))).toBe(1);
        expect(telegramJsonParser.match(chat, await chat.peek(2048))).toBe(1);
    });

    it('claims a whole-account export with account information unticked', () => {
        const head =
            '{\n "about": "Here is the data you requested.",\n "chats": {\n  "about": "",\n  "list": [';
        expect(telegramJsonParser.match(entry('result.json', head), head)).toBeGreaterThan(0.5);
    });

    it('still claims a renamed file on its content', () => {
        const head = JSON.stringify({
            name: 'Sam',
            type: 'personal_chat',
            id: 1,
            messages: [message('Sam', 'user1', 1)],
        });
        expect(telegramJsonParser.match(entry('sam.json', head), head)).toBeGreaterThan(0.5);
    });

    it('leaves other JSON alone', () => {
        const meta =
            '{"participants":[{"name":"A"}],"messages":[{"sender_name":"A","timestamp_ms":1}]}';
        const other = '{"about": "something", "results": []}';
        expect(telegramJsonParser.match(entry('message_1.json', meta), meta)).toBe(0);
        expect(telegramJsonParser.match(entry('result.json', other), other)).toBe(0);
        expect(telegramJsonParser.match(entry('result.txt', '{}'), '{"personal_information"')).toBe(
            0
        );
    });
});

describe('telegramJsonParser — whole-account export', () => {
    it('keeps personal chats and groups, left ones included, and nothing else', async () => {
        const threads = await parse(...fullExport());
        expect(threads.map((t) => t.threadName).sort()).toEqual([
            'Board Game Night',
            'Old Flatmates',
            'Sam Sample',
        ]);
        expect(threads.every((t) => t.network === 'telegram')).toBe(true);
        expect(byName(threads, 'Sam Sample').isGroup).toBe(false);
        expect(byName(threads, 'Board Game Night').isGroup).toBe(true);
        expect(byName(threads, 'Old Flatmates').isGroup).toBe(true);
    });

    it('names the owner from personal_information, in every chat', async () => {
        const threads = await parse(...fullExport());
        for (const thread of threads) {
            expect(thread.self).toBe('Robin Example');
            expect(thread.participants).toContain('Robin Example');
        }
        expect(byName(threads, 'Sam Sample').participants.sort()).toEqual([
            'Robin Example',
            'Sam Sample',
        ]);
    });

    it('drops service lines, calls included', async () => {
        const sam = byName(await parse(...fullExport()), 'Sam Sample');
        // Seven entries in the fixture, one of them a phone call.
        expect(sam.messages).toHaveLength(6);
        expect(sam.messages.every((m) => m.text !== '' || m.kind === 'media')).toBe(true);
    });

    it('flattens formatted text and recognises links', async () => {
        const sam = byName(await parse(...fullExport()), 'Sam Sample');
        const link = sam.messages.find((m) => m.text.startsWith('Rules'));
        expect(link).toMatchObject({
            text: 'Rules are here: https://example.org/rules',
            kind: 'link',
            mediaKind: 'none',
        });
        expect(sam.messages.find((m) => m.text.startsWith('See you'))?.text).toBe(
            'See you at seven then'
        );
    });

    it('sorts attachments into the shared media kinds', async () => {
        const threads = await parse(...fullExport());
        const kinds = [
            ...byName(threads, 'Sam Sample').messages,
            ...byName(threads, 'Board Game Night').messages,
        ]
            .filter((m) => m.kind === 'media')
            .map((m) => m.mediaKind)
            .sort();
        // Photo, voice note, sticker (filed as a photo, as Meta does), GIF.
        expect(kinds).toEqual(['gif', 'photo', 'photo', 'voice']);
    });

    it('spreads reaction counts out, one emoji per reaction', async () => {
        const threads = await parse(...fullExport());
        const all = threads.flatMap((t) => t.messages);
        expect(all.find((m) => m.text.startsWith('Yes!'))?.reactions).toEqual(['👍']);
        // The custom-emoji reaction has nothing to show and is left out.
        expect(all.find((m) => m.text.startsWith('Who has'))?.reactions).toEqual(['😂', '😂']);
    });

    it('names a deleted account the way Telegram does', async () => {
        const group = byName(await parse(...fullExport()), 'Board Game Night');
        expect(group.messages.find((m) => m.text === 'I do, bringing it')?.sender).toBe(
            'Deleted Account'
        );
    });

    it('takes the instant from date_unixtime', async () => {
        const sam = byName(await parse(...fullExport()), 'Sam Sample');
        expect(sam.messages[0].timestampMs).toBe(1712943005 * 1000);
    });
});

describe('telegramJsonParser — single-chat export', () => {
    it("works out the owner from a personal chat's id", async () => {
        const [sam] = await parse(...chatExport());
        expect(sam.threadName).toBe('Sam Sample');
        expect(sam.self).toBe('Robin Example');
        expect(sam.participants.sort()).toEqual(['Robin Example', 'Sam Sample']);
    });

    it('leaves the owner to the usual vote when only groups say nothing', async () => {
        const group = JSON.stringify({
            name: 'Climbing',
            type: 'private_group',
            id: 77,
            messages: [message('Ada', 'user10', 100), message('Bo', 'user11', 200)],
        });
        const [thread] = await parse(entry('ChatExport/result.json', group));
        expect(thread.self).toBeUndefined();
        expect(thread.participants.sort()).toEqual(['Ada', 'Bo']);
    });

    it('merges the same chat exported twice, without doubling it', async () => {
        const threads = await parse(...fixtureEntries('telegramJson'));
        const sam = byName(threads, 'Sam Sample');
        // Six from the full export, plus the one message only the later chat export has.
        expect(sam.messages).toHaveLength(7);
        expect(new Set(sam.messages.map((m) => m.timestampMs)).size).toBe(7);
        expect(threads.filter((t) => t.threadName === 'Sam Sample')).toHaveLength(1);
    });
});

describe('telegramJsonParser — older and damaged files', () => {
    it('reads a local date when date_unixtime is missing, and a numeric from_id', async () => {
        const chat = JSON.stringify({
            name: 'Sam',
            type: 'personal_chat',
            id: 5,
            messages: [
                {
                    id: 1,
                    type: 'message',
                    date: '2019-03-04T21:15:30',
                    from: 'Sam',
                    from_id: 5,
                    text: 'old',
                },
                {
                    id: 2,
                    type: 'message',
                    date: '2019-03-04T21:16:00',
                    from: 'Me',
                    from_id: 6,
                    text: 'yes',
                },
            ],
        });
        const [thread] = await parse(entry('result.json', chat));
        expect(thread.messages[0].timestampMs).toBe(new Date(2019, 2, 4, 21, 15, 30).getTime());
        // `5` reads as user5, the chat's id: so the other sender is the owner.
        expect(thread.self).toBe('Me');
    });

    it('reads a file that starts with a byte-order mark', async () => {
        const chat = JSON.stringify({
            name: 'Sam',
            type: 'personal_chat',
            id: 1,
            messages: [message('Sam', 'user1', 10), message('Me', 'user2', 20)],
        });
        const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(chat)]);
        const [thread] = await parse(entry('result.json', bytes));
        expect(thread.messages).toHaveLength(2);
    });

    it('skips a file that breaks off, whole, and keeps the others', async () => {
        const good = JSON.stringify({
            name: 'Sam',
            type: 'personal_chat',
            id: 1,
            messages: [message('Sam', 'user1', 10)],
        });
        const broken = JSON.stringify({
            name: 'Kim',
            type: 'personal_chat',
            id: 3,
            messages: [message('Kim', 'user3', 10), message('Kim', 'user3', 20)],
        }).slice(0, -30);
        const threads = await parse(entry('a/result.json', broken), entry('b/result.json', good));
        expect(threads.map((t) => t.threadName)).toEqual(['Sam']);
    });

    it('flattens every shape text comes in', () => {
        expect(flattenText('plain')).toBe('plain');
        expect(flattenText(['a ', { type: 'bold', text: 'b' }, ' c'])).toBe('a b c');
        expect(flattenText([{ type: 'mention', text: '@sam' }])).toBe('@sam');
        expect(flattenText(undefined)).toBe('');
    });
});

describe('a Telegram drop, end to end', () => {
    it('fills message rows like any other messaging source', async () => {
        const drop = await readDrop(fixtureEntries('telegramJson'));
        expect(drop.failures).toEqual([]);
        expect(drop.unrecognisedFiles).toBe(0);
        expect(drop.threads.every((t) => t.sourceId === 'telegram-json')).toBe(true);

        const rows = buildMessageRows(drop.threads);
        expect(rows.every((r) => r.network === 'telegram')).toBe(true);

        const sam = rows.filter((r) => r.thread === 'Sam Sample');
        expect(sam.every((r) => r.contact === 'Sam Sample')).toBe(true);
        expect(sam.filter((r) => r.direction === 'sent').map((r) => r.sender)).toEqual(
            Array(3).fill('Robin Example')
        );
        // The wall-clock columns every module shares.
        expect(sam[0].timestamp).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
        expect(sam[0].date).toBe(sam[0].timestamp.slice(0, 10));

        const group = rows.filter((r) => r.thread === 'Board Game Night');
        expect(group.every((r) => r.isGroup && r.contact === 'Board Game Night')).toBe(true);
    });
});
