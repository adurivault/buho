import { appleDateToMs } from '#lib/data/sources/imessage/chatDb.ts';
import { readTelegramExport } from '#lib/data/sources/telegramJson/parser.ts';
import { describe, expect, it } from 'vitest';
import { parseWhatsappChat } from '#lib/data/sources/whatsappText/parser.ts';
import { buildMessageRows } from '#lib/data/import/buildRows.ts';
import {
    GAP_EDGES,
    type ChatsSummary,
    type DayMessage,
} from '#lib/data/queries/messagesGuideQueries.ts';
import { fixMojibake } from '#lib/data/import/text.ts';
import type { ImportEntry } from '#lib/data/sources/types.ts';
import {
    SESSION_BIN,
    chatListing,
    chatRows,
    excerpt,
    extraParts,
    formatGap,
    gapRows,
    messageMarks,
    metaListing,
    imessageListing,
    listNames,
    telegramListing,
    reactionRows,
    shareUnder,
} from './messagesGuide';
import { percent } from '#lib/utils/format.ts';

const entry = (name: string, text: string): ImportEntry => ({
    path: name,
    name,
    peek: async (length) => text.slice(0, length),
    text: async () => text,
    bytes: async () => new TextEncoder().encode(text),
});

const parse = (text: string) => parseWhatsappChat(text, entry('WhatsApp Chat with Sam.txt', text));

describe('the example chat', () => {
    const thread = parse(chatListing.map((line) => line.value).join('\n'))!;

    it('is a chat the parser reads, the notice left out and the two lines kept as one', () => {
        expect(thread.threadName).toBe('Sam');
        expect(thread.isGroup).toBe(false);
        expect(thread.messages.map((message) => message.kind)).toEqual([
            'text',
            'text',
            'media',
            'link',
            'placeholder',
        ]);
        expect(thread.messages[1].text).toBe('Yes!\nLunch at the usual place?');
    });

    it('takes Alex, who wrote the most, for the one exporting', () => {
        const rows = buildMessageRows([{ ...thread, sourceId: 'whatsapp-text' }]);
        expect(rows.map((row) => row.direction)).toEqual([
            'received',
            'sent',
            'sent',
            'sent',
            'received',
        ]);
    });

    it('fades the line the parser leaves out, and only that one', () => {
        expect(chatListing.filter((line) => line.muted)).toHaveLength(1);
        expect(chatListing[0].value).toContain('end-to-end encrypted');
    });
});

describe('messageMarks', () => {
    const message = (overrides: Partial<DayMessage>): DayMessage => ({
        at: '2024-03-01 14:33:00',
        minute: 873,
        chat: 'Sam',
        isGroup: false,
        sender: 'Sam',
        direction: 'received',
        kind: 'text',
        mediaKind: 'none',
        text: 'Are you free tomorrow?',
        ...overrides,
    });

    it('draws theirs pale and yours in ink, each with its chat and its sender', () => {
        const marks = messageMarks([
            message({}),
            message({ minute: 875, sender: 'Alex', direction: 'sent', text: '' }),
        ]);
        expect(marks[0]).toMatchObject({
            id: '0',
            start: 873,
            title: '14:33 · Sam',
            lines: ['Sam', 'Are you free tomorrow?'],
            faint: true,
        });
        expect(marks[1]).toMatchObject({ faint: false, lines: ['Alex'] });
    });
});

describe('gaps', () => {
    it('has one label per bin, and opens conversations from six hours up', () => {
        expect(gapRows([])).toHaveLength(GAP_EDGES.length + 1);
        expect(GAP_EDGES[SESSION_BIN - 1]).toBe(6 * 3_600);
    });

    it('shows every bin in order, the empty ones too, marking the conversation openers', () => {
        const rows = gapRows([
            { bin: 0, messages: 6 },
            { bin: 6, messages: 2 },
        ]);
        expect(rows.map((row) => row.figure)).toEqual(
            ['75%', '0%', '0%', '0%', '0%', '0%', '25%', '0%'].map((figure) =>
                figure.replace(/\d+/, (n) => Number(n).toLocaleString())
            )
        );
        expect(rows.filter((row) => row.detail).map((row) => row.id)).toEqual(['5', '6', '7']);
        expect(rows[5].detail).toBe('new conversation');
    });

    it('stops where replies stop', () => {
        expect(gapRows([{ bin: 1, messages: 3 }], SESSION_BIN)).toHaveLength(SESSION_BIN);
    });

    it('measures the back-and-forth', () => {
        expect(
            shareUnder(
                [
                    { bin: 0, messages: 3 },
                    { bin: 1, messages: 1 },
                    { bin: 7, messages: 4 },
                ],
                2
            )
        ).toBe(0.5);
        expect(shareUnder([], 2)).toBe(0);
    });
});

describe('wording', () => {
    it('words a gap in its largest unit', () => {
        expect(formatGap(1)).toBe('1 second');
        expect(formatGap(45)).toBe('45 seconds');
        expect(formatGap(120)).toBe('2 minutes');
        expect(formatGap(3 * 3_600)).toBe('3 hours');
        expect(formatGap(2 * 86_400)).toBe('2 days');
    });

    it('cuts a long text with an ellipsis, and leaves a short one alone', () => {
        expect(excerpt('short')).toBe('short');
        expect(excerpt('a'.repeat(100), 10)).toBe(`${'a'.repeat(9)}…`);
    });
});

describe('chatRows', () => {
    it('ranks the chats against the busiest, the reader’s share beside each', () => {
        const rows = chatRows([
            { chat: 'Sam', isGroup: false, messages: 8, sent: 4 },
            { chat: 'Climbing club', isGroup: true, messages: 2, sent: 1 },
        ]);
        expect(rows.map((row) => [row.label, row.detail, row.share])).toEqual([
            ['Sam', `${percent(0.5)} yours`, 1],
            ['Climbing club', `group · ${percent(0.5)} yours`, 0.25],
        ]);
    });
});

describe('metaListing', () => {
    /** The listing's left column, as the text it prints. */
    const text = metaListing
        .map(
            (line) =>
                `${'  '.repeat(line.indent ?? 0)}${line.key === undefined ? '' : `"${line.key}": `}${line.value}${line.comma ? ',' : ''}`
        )
        .join('\n');

    it('is a message as Meta writes it: valid JSON, its accents and emoji garbled', () => {
        const message = JSON.parse(text);
        expect(Object.keys(message)).toEqual([
            'sender_name',
            'timestamp_ms',
            'content',
            'reactions',
        ]);
        expect(message.content).toBe('Coffee at the cafÃ©?');
        expect(fixMojibake(message.content)).toBe('Coffee at the café?');
        expect(fixMojibake(message.reactions[0].reaction)).toBe('❤');
    });
});

describe('extraParts', () => {
    const summary = (media: Record<string, number>, link = 0) =>
        ({ media, kinds: { link } }) as unknown as ChatsSummary;

    it('lists the kinds there are, with how many, in a fixed order', () => {
        expect(extraParts(summary({ voice: 1, photo: 12 }, 6))).toEqual([
            { key: 'photo', value: (12).toLocaleString(), noun: 'photos' },
            { key: 'voice', value: '1', noun: 'voice message' },
            { key: 'link', value: '6', noun: 'links' },
        ]);
        expect(extraParts(summary({}))).toEqual([]);
    });

    it('holds three places before any export', () => {
        expect(extraParts(null).map((part) => [part.value, part.noun])).toEqual([
            [null, 'photos'],
            [null, 'voice messages'],
            [null, 'links'],
        ]);
    });
});

describe('reactionRows', () => {
    it('ranks the reactions against the most used, with the share on the reader’s messages', () => {
        const rows = reactionRows([
            { emoji: '❤', onYours: 30, onTheirs: 10 },
            { emoji: '😆', onYours: 0, onTheirs: 10 },
        ]);
        expect(rows.map((row) => [row.label, row.figure, row.share, row.detail])).toEqual([
            ['❤', '40', 1, `${percent(0.75)} on yours`],
            ['😆', '10', 0.25, `${percent(0)} on yours`],
        ]);
    });
});

/** A listing's left column, as the text it prints. */
const asText = (lines: typeof telegramListing) =>
    lines
        .map(
            (line) =>
                `${line.key === undefined ? '' : `"${line.key}": `}${line.value}${line.comma ? ',' : ''}`
        )
        .join('\n');

describe('telegramListing', () => {
    it('is a message the parser reads: valid JSON, both its times the same instant', async () => {
        const message = JSON.parse(asText(telegramListing));
        expect(Date.parse(`${message.date}+01:00`) / 1000).toBe(Number(message.date_unixtime));
        const chat = {
            name: 'Sam Sample',
            type: 'personal_chat',
            id: 1000002,
            messages: [message],
        };
        const read = await readTelegramExport(new TextEncoder().encode(JSON.stringify(chat)));
        expect(read!.chats[0].messages.get(2041)).toMatchObject({
            text: 'Coffee here? https://example.com/menu',
            kind: 'link',
            reactions: ['❤'],
        });
    });
});

describe('imessageListing', () => {
    it('writes its dates in nanoseconds of Apple’s calendar', () => {
        const value = (key: string) =>
            Number(imessageListing().find((line) => line.key === key)!.value);
        expect(new Date(appleDateToMs(value('date'))).toISOString()).toBe(
            '2024-03-01T14:15:00.000Z'
        );
        expect(appleDateToMs(value('date_read')) - appleDateToMs(value('date'))).toBe(120_000);
    });
});

describe('listNames', () => {
    it('makes a sentence of any number of names', () => {
        expect(listNames([])).toBe('');
        expect(listNames(['Alex'])).toBe('Alex');
        expect(listNames(['Alex', 'Sam', 'Robin'])).toBe('Alex, Sam and Robin');
    });
});
