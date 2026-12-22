import { describe, expect, it } from 'vitest';
import type { MessageBasePoint } from '#lib/data/queries/messagesQueries.ts';
import { rankContacts, readThread } from './conversations';

const message = (over: Partial<MessageBasePoint>): MessageBasePoint => ({
    x: 0,
    y: 0,
    at: '2024-03-01 10:00:00',
    matched: true,
    dow: '5',
    year: '2024',
    searchTerm: '',
    searchMask: 0,
    msgIndex: 0,
    fNetwork: 'Messenger',
    fContact: 'Ana',
    fDirection: 'Received',
    fType: 'text',
    fMediaKind: 'none',
    fReacted: 'No reaction',
    fLength: '≤10',
    text: '',
    reactions: '',
    words: 1,
    chars: 5,
    isGroup: false,
    fSender: 'Ana',
    emojis: [],
    ...over,
});

describe('rankContacts', () => {
    it('ranks the conversations by what they weigh, and splits each by direction', () => {
        const points = [
            message({ fContact: 'Ana' }),
            message({ fContact: 'Ana', fDirection: 'Sent' }),
            message({ fContact: 'Bo', fDirection: 'Sent', words: 10 }),
        ];
        expect(rankContacts(points, () => 1)).toMatchObject([
            { contact: 'Ana', messages: 2, sent: 1 },
            { contact: 'Bo', messages: 1, sent: 1 },
        ]);
        expect(rankContacts(points, (p) => p.words)[0]).toMatchObject({ contact: 'Bo', sent: 10 });
    });

    it('splits a group between its people, past ten into "Other"', () => {
        const crew = (sender: string, words: number) =>
            message({ fContact: 'Crew', isGroup: true, fSender: sender, words });
        const points = Array.from({ length: 12 }, (_, i) => crew(`Person ${i}`, 20 - i));
        const [row] = rankContacts(points, (p) => p.words);
        expect(row.isGroup).toBe(true);
        expect(row.parts).toHaveLength(11);
        expect(row.parts![0]).toEqual({ sender: 'Person 0', value: 20 });
        expect(row.parts![10]).toEqual({ sender: 'Other', value: 10 + 9 });
    });

    it('leaves a one-to-one thread whole', () => {
        expect(rankContacts([message({})], () => 1)[0].parts).toBeUndefined();
    });
});

describe('readThread', () => {
    const thread = Array.from({ length: 10 }, (_, i) => message({ msgIndex: i }));
    const ids = (messages: MessageBasePoint[]) => messages.map((m) => m.msgIndex);

    it('opens on the end', () => {
        const excerpt = readThread(thread, { focus: null, before: 3, after: 2 });
        expect(ids(excerpt.messages)).toEqual([7, 8, 9]);
        expect(excerpt).toMatchObject({ later: 0, hits: [], focus: null });
    });

    it('opens around a message, and counts what comes after', () => {
        const excerpt = readThread(thread, { focus: 4, before: 2, after: 1 });
        expect(ids(excerpt.messages)).toEqual([2, 3, 4, 5]);
        expect(excerpt).toMatchObject({ later: 4, focus: 4 });
    });

    it('opens on the latest match of a search, also when the focus is filtered out', () => {
        const found = thread.map((m, i) => ({ ...m, searchTerm: i === 2 || i === 6 ? 'hi' : '' }));
        for (const focus of [null, 99]) {
            const excerpt = readThread(found, { focus, before: 1, after: 1 });
            expect(ids(excerpt.messages)).toEqual([5, 6, 7]);
            expect(excerpt).toMatchObject({ hits: [2, 6], focus: 6 });
        }
    });
});
