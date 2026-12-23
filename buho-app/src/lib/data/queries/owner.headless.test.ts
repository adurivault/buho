import { beforeEach, describe, expect, it } from 'vitest';
import { MESSAGES_TABLE, dropTable, insertRows, query } from '#lib/data/db/index.ts';
import { buildMessageRows } from '#lib/data/import/buildRows.ts';
import type { ParsedThread } from '#lib/types/messages.ts';
import { useHeadlessEngine } from '../db/headless.testutil';
import { getCorrespondents, getOwners, setOwner } from './owner';

const T0 = new Date(2024, 4, 1, 10).getTime();

function thread(name: string, senders: string[], over: Partial<ParsedThread> = {}): ParsedThread {
    const participants = [...new Set(senders)];
    return {
        network: 'whatsapp',
        sourceId: 'whatsapp-text',
        threadName: name,
        participants,
        isGroup: participants.length > 2,
        messages: senders.map((sender, i) => ({
            sender,
            text: `message ${i}`,
            timestampMs: T0 + i * 60_000,
            kind: 'text',
            mediaKind: 'none',
            reactions: [],
            isUnsent: false,
        })),
        ...over,
    };
}

const read = () =>
    query<{ thread: string; sender: string; direction: string; contact: string }>(
        'SELECT DISTINCT thread, sender, direction, contact FROM messages ORDER BY ALL'
    );

useHeadlessEngine();

describe('who the reader is', () => {
    beforeEach(() => dropTable('messages'));

    it('has nobody to name before any message', async () => {
        expect(await getOwners()).toEqual(new Map());
    });

    it('lists the names that write, those in the most chats first', async () => {
        await insertRows(
            MESSAGES_TABLE,
            buildMessageRows([
                thread('Club', ['Alice', 'Alice', 'Alice', 'Me', 'Bob']),
                thread('Bob', ['Bob', 'Me']),
            ])
        );
        expect(await getCorrespondents('whatsapp')).toEqual([
            { name: 'Bob', threads: 2, messages: 2 },
            { name: 'Me', threads: 2, messages: 2 },
            { name: 'Alice', threads: 1, messages: 3 },
        ]);
    });

    it('turns the conversations round once told', async () => {
        // A renamed file says nothing of who it is with, so the loudest is taken for the owner.
        await insertRows(
            MESSAGES_TABLE,
            buildMessageRows([
                thread('my chat', ['Alice', 'Alice', 'Me']),
                thread('Alice', ['Alice', 'Me'], { network: 'messenger', sourceId: 'meta-json' }),
            ])
        );
        expect((await getOwners()).get('whatsapp')).toEqual(['Alice']);

        await setOwner('whatsapp', ['Me']);

        expect((await getOwners()).get('whatsapp')).toEqual(['Me']);
        expect((await read()).filter((row) => row.thread === 'my chat')).toEqual([
            { thread: 'my chat', sender: 'Alice', direction: 'received', contact: 'Alice' },
            { thread: 'my chat', sender: 'Me', direction: 'sent', contact: 'Alice' },
        ]);
    });

    it('leaves the other services alone', async () => {
        await insertRows(
            MESSAGES_TABLE,
            buildMessageRows([
                thread('Alice', ['Alice', 'Me']),
                thread('Alice', ['Alice', 'Me M.'], {
                    network: 'messenger',
                    sourceId: 'meta-json',
                }),
            ])
        );
        await setOwner('whatsapp', ['Alice']);
        expect((await getOwners()).get('messenger')).toEqual(['Me M.']);
    });
});
