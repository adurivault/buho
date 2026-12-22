import { describe, expect, it } from 'vitest';
import type { MessageBasePoint } from '#lib/data/queries/messagesQueries.ts';
import {
    conversationTimelines,
    orderConversations,
    readThread,
    timelineRuns,
} from './conversations';
import type { TimeBuckets } from './timeBuckets';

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

const day = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** January, February and March 2024. */
const MONTHS: TimeBuckets = {
    unit: 'month',
    edges: ['2024-01-01', '2024-02-01', '2024-03-01', '2024-04-01'].map(day),
};

const on = (date: string, over: Partial<MessageBasePoint> = {}) =>
    message({ x: day(date), at: `${date} 10:00:00`, ...over });

describe('conversationTimelines', () => {
    const points = [
        on('2024-01-05', { fContact: 'Ana' }),
        on('2024-03-31', { fContact: 'Ana', fDirection: 'Sent' }),
        on('2024-02-10', { fContact: 'Bo', fDirection: 'Sent', words: 10 }),
    ];

    it('sums up each conversation and spreads it over the buckets', () => {
        const { rows, count, peak } = conversationTimelines(points, () => 1, MONTHS);
        expect(rows).toMatchObject([
            {
                contact: 'Ana',
                total: 2,
                sent: 1,
                first: day('2024-01-05'),
                last: day('2024-03-31'),
                amounts: [1, 0, 1],
            },
            { contact: 'Bo', total: 1, sent: 1, amounts: [0, 1, 0] },
        ]);
        expect({ count, peak }).toEqual({ count: 2, peak: 1 });
    });

    it('ranks and scales by the measure', () => {
        const { rows, peak } = conversationTimelines(points, (p) => p.words, MONTHS);
        expect(rows[0]).toMatchObject({ contact: 'Bo', total: 10, sent: 10 });
        expect(peak).toBe(10);
    });

    it('lists the hundred biggest, and counts them all', () => {
        const many = Array.from({ length: 130 }, (_, i) =>
            on('2024-01-05', { fContact: `Contact ${i}`, words: i })
        );
        const { rows, count } = conversationTimelines(many, (p) => p.words, MONTHS);
        expect(rows).toHaveLength(100);
        expect(rows[0].contact).toBe('Contact 129');
        expect(count).toBe(130);
    });

    it('names the people of a group, past five as "Other"', () => {
        const crew = Array.from({ length: 7 }, (_, i) =>
            on('2024-01-05', {
                fContact: 'Crew',
                isGroup: true,
                fSender: `Person ${i}`,
                words: 20 - i,
            })
        );
        const [row] = conversationTimelines(crew, (p) => p.words, MONTHS).rows;
        expect(row.people).toHaveLength(6);
        expect(row.people![0]).toEqual({ sender: 'Person 0', value: 20 });
        expect(row.people![5]).toEqual({ sender: 'Other', value: 15 + 14 });
    });

    it('names nobody in a one-to-one thread', () => {
        expect(conversationTimelines(points, () => 1, MONTHS).rows[0].people).toBeUndefined();
    });
});

describe('orderConversations', () => {
    const { rows } = conversationTimelines(
        [
            on('2024-02-01', { fContact: 'Big', words: 9 }),
            on('2024-03-02', { fContact: 'Late', words: 5 }),
            on('2024-01-03', { fContact: 'Early', words: 3 }),
            on('2024-02-01', { fContact: 'Small', words: 1 }),
        ],
        (p) => p.words,
        MONTHS
    );
    const names = (order: Parameters<typeof orderConversations>[1]) =>
        orderConversations(rows, order).map(({ contact }) => contact);

    it('orders by size, first message or last message, the bigger first on a tie', () => {
        expect(names('biggest')).toEqual(['Big', 'Late', 'Early', 'Small']);
        expect(names('oldest')).toEqual(['Early', 'Big', 'Small', 'Late']);
        expect(names('latest')).toEqual(['Late', 'Big', 'Small', 'Early']);
    });
});

describe('timelineRuns', () => {
    it('joins neighbours of one shade and leaves the empty buckets out', () => {
        expect(timelineRuns([100, 100, 0, 1, 0], 100, 4)).toEqual([
            { from: 0, to: 2, level: 4 },
            { from: 3, to: 4, level: 1 },
        ]);
    });

    it('shades by the square root, so a quarter of the peak is half way up', () => {
        expect(timelineRuns([25], 100, 4)[0].level).toBe(2);
    });

    it('draws nothing where the measure weighs nothing', () => {
        expect(timelineRuns([0, 0], 0, 4)).toEqual([]);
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
