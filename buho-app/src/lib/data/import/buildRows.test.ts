import { describe, it, expect } from 'vitest';
import { buildMessageRows } from './buildRows';
import type { ParsedMessage, ParsedThread } from '#lib/types/messages.ts';

const T0 = new Date(2024, 4, 1, 10, 0, 0).getTime();

function msg(sender: string, offsetMin: number, text = 'hi'): ParsedMessage {
    return {
        sender,
        text,
        timestampMs: T0 + offsetMin * 60_000,
        kind: 'text',
        mediaKind: 'none',
        reactions: [],
        isUnsent: false,
    };
}

function thread(
    sourceId: string,
    contact: string,
    me: string,
    messages: ParsedMessage[]
): ParsedThread {
    return {
        network: 'messenger',
        sourceId,
        threadName: contact,
        participants: [me, contact],
        isGroup: false,
        messages,
    };
}

describe('buildMessageRows — identity across exports', () => {
    /**
     * One chat where the other side wrote more: the vote alone would elect them.
     * An export that names its owner, as Telegram's does, wins over the vote.
     */
    it('takes the owner an export names over the vote', () => {
        const chatty = {
            ...thread('telegram-json', 'Alice', 'Me', [
                msg('Alice', 0),
                msg('Alice', 1),
                msg('Me', 2),
            ]),
            self: 'Me',
        };

        const rows = buildMessageRows([chatty]);

        expect(rows.map((r) => r.direction)).toEqual(['received', 'received', 'sent']);
        expect(rows.every((r) => r.contact === 'Alice')).toBe(true);
    });

    /**
     * Meta ships the same account under two different display names: the standard
     * download says "Jules Marin", the secure-storage download says
     * "Jules Du Marin". Both are Messenger. Voting across them elects one and
     * marks every message of the other export as received.
     */
    it('settles who the owner is per export, not per network', () => {
        const standard = [
            thread('meta-json', 'Alice', 'Jules Marin', [
                msg('Jules Marin', 0),
                msg('Alice', 1),
                msg('Jules Marin', 2),
            ]),
        ];
        const encrypted = [
            thread('normalized-json', 'Bob', 'Jules Du Marin', [
                msg('Jules Du Marin', 10),
                msg('Bob', 11),
            ]),
        ];

        const rows = buildMessageRows([...standard, ...encrypted]);

        expect(rows.filter((r) => r.direction === 'sent')).toHaveLength(3);
        // The name from the other export must not be mistaken for a contact.
        expect(rows.filter((r) => r.sender === 'Jules Du Marin')[0].direction).toBe('sent');
    });

    it('never treats one of the owner names as a contact', () => {
        const rows = buildMessageRows([
            thread('meta-json', 'Alice', 'Jules Marin', [msg('Jules Marin', 0), msg('Alice', 1)]),
            thread('normalized-json', 'Alice', 'Jules Du Marin', [
                msg('Jules Du Marin', 5),
                msg('Alice', 6),
            ]),
        ]);

        expect(new Set(rows.map((r) => r.contact))).toEqual(new Set(['Alice']));
    });

    /** The other person wrote more: a vote on who speaks the most would elect them. */
    it('knows a conversation of two is named after the other one', () => {
        const rows = buildMessageRows([
            thread('whatsapp-text', 'Alice', 'Me', [
                msg('Alice', 0),
                msg('Alice', 1),
                msg('Me', 2),
            ]),
        ]);

        expect(rows.map((r) => r.direction)).toEqual(['received', 'received', 'sent']);
        expect(rows.every((r) => r.contact === 'Alice')).toBe(true);
    });

    it('takes nobody for the owner when only the other one ever wrote', () => {
        const rows = buildMessageRows([
            {
                ...thread('whatsapp-text', 'Alice', 'Me', [msg('Alice', 0)]),
                participants: ['Alice'],
            },
        ]);

        expect(rows.map((r) => r.direction)).toEqual(['received']);
        expect(rows[0].contact).toBe('Alice');
    });

    it('recognises in a group the owner it already knows', () => {
        const group: ParsedThread = {
            ...thread('whatsapp-text', 'Hiking club', 'Me', [
                msg('Alice', 0),
                msg('Alice', 1),
                msg('Me', 2),
                msg('Bob', 3),
            ]),
            participants: ['Alice', 'Me', 'Bob'],
            isGroup: true,
        };

        // On its own, the group's loudest member is all there is to go by.
        expect(buildMessageRows([group]).filter((r) => r.direction === 'sent')).toHaveLength(2);

        const rows = buildMessageRows([group], new Map([['messenger', ['Me']]]));
        expect(rows.filter((r) => r.direction === 'sent').map((r) => r.sender)).toEqual(['Me']);
    });

    it('drops a known owner a conversation turns out to be with', () => {
        const rows = buildMessageRows(
            [thread('whatsapp-text', 'Alice', 'Me', [msg('Alice', 0), msg('Me', 1)])],
            new Map([['messenger', ['Alice']]])
        );
        expect(rows.map((r) => r.direction)).toEqual(['received', 'sent']);
    });

    it('still works with a single export', () => {
        const rows = buildMessageRows([
            thread('meta-json', 'Alice', 'Me', [msg('Me', 0), msg('Alice', 1)]),
        ]);

        expect(rows.map((r) => r.direction)).toEqual(['sent', 'received']);
    });
});
