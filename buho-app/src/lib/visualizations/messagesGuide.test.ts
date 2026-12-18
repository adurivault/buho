import { describe, expect, it } from 'vitest';
import { parseWhatsappChat } from '#lib/data/sources/whatsappText/parser.ts';
import { buildMessageRows } from '#lib/data/import/buildRows.ts';
import { GAP_EDGES, type DayMessage } from '#lib/data/queries/messagesGuideQueries.ts';
import type { ImportEntry } from '#lib/data/sources/types.ts';
import {
    EXAMPLE_CHAT,
    EXAMPLE_MESSAGE,
    LINE_GRAMMARS,
    SESSION_BIN,
    busiestDay,
    chatListing,
    excerpt,
    filesListing,
    focusDay,
    formatGap,
    gapRows,
    messageListing,
    messageMarks,
    shareUnder,
} from './messagesGuide';

const entry = (name: string, text: string): ImportEntry => ({
    path: name,
    name,
    binary: false,
    peek: async (length) => text.slice(0, length),
    text: async () => text,
    bytes: async () => new TextEncoder().encode(text),
});

const parse = (text: string) => parseWhatsappChat(text, entry('WhatsApp Chat with Sam.txt', text));

describe('the example chat', () => {
    const thread = parse(EXAMPLE_CHAT)!;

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

    it('stores the row the guide shows for it, with Alex as the one exporting', () => {
        const { rows, self } = buildMessageRows([{ ...thread, sourceId: 'whatsapp-text' }]);
        expect(self.whatsapp).toBe('Alex');
        const answer = rows[1];
        expect({
            thread: answer.thread,
            contact: answer.contact,
            isGroup: answer.isGroup,
            sender: answer.sender,
            direction: answer.direction,
            timestamp: answer.timestamp,
            msgType: answer.msgType,
            mediaKind: answer.mediaKind,
            text: answer.text,
            gapSeconds: answer.gapSeconds,
            replyDelaySeconds: answer.replyDelaySeconds,
            isSessionStart: answer.isSessionStart,
        }).toEqual(EXAMPLE_MESSAGE);
    });

    it('fades the line the parser leaves out, and only that one', () => {
        expect(chatListing.filter((line) => line.muted)).toHaveLength(1);
        expect(chatListing[0].value).toContain('end-to-end encrypted');
    });
});

describe('the three grammars', () => {
    const at = (line: string) => new Date(parse(line)!.messages[0].timestampMs);

    it('read the same minute on an iPhone and on Android', () => {
        for (const { line } of LINE_GRAMMARS.slice(0, 2)) {
            const date = at(line);
            expect([date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()]).toEqual([
                2, 1, 14, 33,
            ]);
        }
    });

    it('need a date that settles the order before a US line reads as March', () => {
        const [, , us] = LINE_GRAMMARS;
        // Alone, 3/1/24 could be either, and the day comes first.
        expect(at(us.line).getMonth()).toBe(0);
        // One date that only reads one way settles the whole file.
        const settled = parse(`${us.line}\n3/14/24, 9:00 AM - Sam: Pi day`)!;
        const first = new Date(settled.messages[0].timestampMs);
        expect([first.getMonth(), first.getDate(), first.getHours()]).toEqual([2, 1, 14]);
    });
});

describe('filesListing', () => {
    it('counts the chats and groups once there are some', () => {
        const last = filesListing({ chats: 12, groups: 1 }).at(-1)!;
        expect(last.note).toBe(
            `${(12).toLocaleString()} chats, ${(1).toLocaleString()} of them a group`
        );
        expect(filesListing(null).at(-1)!.note).toBe('As many files as chats exported');
    });
});

describe('messageListing', () => {
    it('reads as JSON: an object, every field but the last followed by a comma', () => {
        const lines = messageListing(EXAMPLE_MESSAGE);
        expect(lines[0].value).toBe('{');
        expect(lines.at(-1)!.value).toBe('}');
        const fields = lines.slice(1, -1);
        expect(fields.slice(0, -1).every((line) => line.comma)).toBe(true);
        expect(fields.at(-1)!.comma).toBe(false);
        expect(fields.map((line) => line.key)).not.toContain('media_kind');
        expect(lines.find((line) => line.key === 'text')!.value).toBe(
            JSON.stringify('Yes!\nLunch at the usual place?')
        );
    });

    it('says what a gap, a reply and a new conversation mean for that row', () => {
        const note = (key: string, row = EXAMPLE_MESSAGE) =>
            messageListing(row).find((line) => line.key === key)!.note;
        expect(note('gap_seconds')).toBe('2 minutes after the one before');
        expect(note('reply_delay_seconds')).toBe('The sender changed: a reply');

        const opener = {
            ...EXAMPLE_MESSAGE,
            gapSeconds: 86_400,
            replyDelaySeconds: 86_400,
            isSessionStart: true,
        };
        expect(note('reply_delay_seconds', opener)).toBe('A new conversation: not a reply');
        expect(note('is_session_start', opener)).toBe('Opens a conversation');

        const first = { ...EXAMPLE_MESSAGE, gapSeconds: null, replyDelaySeconds: null };
        expect(note('gap_seconds', first)).toBe('The first message of the chat');

        const value = (key: string, row: typeof EXAMPLE_MESSAGE) =>
            messageListing(row).find((line) => line.key === key)!.value;
        const fractional = { ...EXAMPLE_MESSAGE, gapSeconds: 64.058, replyDelaySeconds: 64.058 };
        expect(value('gap_seconds', fractional)).toBe('64');
        expect(value('reply_delay_seconds', fractional)).toBe('64');
    });

    it('names the media kind of a media row, and cuts a long text short', () => {
        const lines = messageListing({
            ...EXAMPLE_MESSAGE,
            msgType: 'media',
            mediaKind: 'photo',
            text: 'x'.repeat(200),
        });
        expect(lines.find((line) => line.key === 'media_kind')?.value).toBe('"photo"');
        expect(lines.find((line) => line.key === 'text')?.note).toBe('Cut short here');
    });
});

describe('messageMarks', () => {
    const message = (overrides: Partial<DayMessage>): DayMessage => ({
        msgIndex: 0,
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

describe('days', () => {
    const days = Array.from({ length: 21 }, (_, index) => ({
        date: `2024-03-${String(index + 1).padStart(2, '0')}`,
        messages: index === 20 ? 900 : index + 1,
    }));

    it('opens on a full day, not on the record', () => {
        expect(focusDay(days)).toBe('2024-03-18');
        expect(focusDay([])).toBeNull();
    });

    it('finds the record', () => {
        expect(busiestDay(days)).toEqual({ date: '2024-03-21', messages: 900 });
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
