import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';

const state = vi.hoisted(() => ({ messages: false, sample: false }));

// jsdom lays nothing out, so it has no scrolling to do.
Element.prototype.scrollIntoView = () => {};

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return {
                listening: false,
                positions: false,
                messages: state.messages,
                activity: false,
                steps: false,
                health: false,
            };
        },
        get isLoading() {
            return false;
        },
        isSample: () => state.sample,
    },
}));

// The constellation draws on a canvas jsdom does not have; the year strips draw real SVG.
vi.mock('#lib/components/visualizations/ConstellationChart.svelte', () => ({
    default: () => {},
}));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));

vi.mock('#lib/data/queries/messagesGuideQueries.ts', () => ({
    getChatsSummary: vi.fn(),
    getChatDays: vi.fn(),
    getChatPoints: vi.fn().mockResolvedValue([]),
    getDayMessages: vi.fn(),
    getStoredMessage: vi.fn(),
    getGapBins: vi.fn(),
    getReplyTimes: vi.fn(),
}));

import * as queries from '#lib/data/queries/messagesGuideQueries.ts';
import type { ChatsSummary, DayMessage } from '#lib/data/queries/messagesGuideQueries.ts';

const STEP_TITLES = [
    'One file per chat',
    'One line per message',
    'Day first, or month first',
    'Lines that are not quite messages',
    'Names, and which one is you',
    'What the file leaves out',
    'One message, as Buho reads it',
    'One day, rebuilt',
    'Every message',
    'Where a conversation ends',
    'How long a reply takes',
    'Totals',
];

const SUMMARY: ChatsSummary = {
    chats: 3,
    groups: 1,
    messages: 120,
    sent: 50,
    days: 2,
    firstDate: '2024-03-01',
    lastDate: '2024-03-02',
    words: 900,
    senders: 5,
    conversations: 14,
    kinds: { text: 100, media: 12, link: 6, placeholder: 2 },
    selves: ['Alex'],
};

const message = (overrides: Partial<DayMessage>): DayMessage => ({
    msgIndex: 0,
    at: '2024-03-02 09:00:00',
    minute: 540,
    chat: 'Sam',
    isGroup: false,
    sender: 'Sam',
    direction: 'received',
    kind: 'text',
    mediaKind: 'none',
    text: 'Are you free tomorrow?',
    ...overrides,
});

/** Compared with spaces folded: a locale may group digits with a narrow space. */
const fold = (text: string | null) => (text ?? '').replace(/\s+/g, ' ');

describe('WhatsApp guide', () => {
    beforeEach(() => {
        state.messages = false;
        state.sample = false;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('before any export is loaded', () => {
        it('reads as an article: a title, then every step in order', () => {
            render(Page);

            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a WhatsApp chat export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('shows the lines as a phone writes them, the notice faded', () => {
            render(Page);
            const chat = screen.getByRole('group', { name: 'A few minutes of a chat' });
            expect(chat).toHaveTextContent('01/03/2024, 14:36 - Alex: <Media omitted>');
            expect(within(chat).getByText('From WhatsApp, no name: left out')).toHaveClass('muted');

            const grammars = screen.getByRole('group', {
                name: 'One message, as three phones write it',
            });
            expect(grammars).toHaveTextContent('[01/03/2024, 14:33:05] Sam:');
        });

        it('shows the example row, worked out from the example chat', () => {
            render(Page);
            const row = screen.getByRole('group', { name: 'An example message' });
            expect(row).toHaveTextContent('"sender": "Alex"');
            expect(row).toHaveTextContent('"reply_delay_seconds": 120');
            expect(screen.getByText(/This one is Alex's answer above/)).toBeInTheDocument();
        });

        it('offers the way in, and claims nothing about an export it has not seen', () => {
            render(Page);

            expect(screen.getByText('Drop your export to draw them')).toBeInTheDocument();
            expect(screen.queryByText('In your export')).not.toBeInTheDocument();
            expect(queries.getChatsSummary).not.toHaveBeenCalled();
        });

        it('points on to the Explorer and the Others page', () => {
            render(Page);
            expect(screen.getByRole('link', { name: 'Open the Explorer' })).toHaveAttribute(
                'href',
                '/messages/explore'
            );
            expect(screen.getByRole('link', { name: 'See Others' })).toHaveAttribute(
                'href',
                '/messages/others'
            );
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.messages = true;
            vi.mocked(queries.getChatsSummary).mockResolvedValue(SUMMARY);
            vi.mocked(queries.getChatDays).mockResolvedValue([
                { date: '2024-03-01', messages: 20 },
                { date: '2024-03-02', messages: 100 },
            ]);
            vi.mocked(queries.getGapBins).mockResolvedValue([
                { bin: 0, messages: 60 },
                { bin: 1, messages: 30 },
                { bin: 5, messages: 10 },
            ]);
            vi.mocked(queries.getReplyTimes).mockResolvedValue({
                mine: [{ bin: 1, messages: 4 }],
                theirs: [{ bin: 2, messages: 3 }],
                myMedianSeconds: 120,
                theirMedianSeconds: 600,
            });
            vi.mocked(queries.getDayMessages).mockResolvedValue([
                message({ msgIndex: 7 }),
                message({ msgIndex: 8, minute: 545, sender: 'Alex', direction: 'sent' }),
            ]);
            vi.mocked(queries.getStoredMessage).mockResolvedValue({
                thread: 'Sam',
                contact: 'Sam',
                isGroup: false,
                sender: 'Alex',
                direction: 'sent',
                timestamp: '2024-03-02 09:05:00',
                msgType: 'text',
                mediaKind: 'none',
                text: 'Sure',
                gapSeconds: 300,
                replyDelaySeconds: 300,
                isSessionStart: false,
            });
        });

        it('opens a full day on one of your replies, and shows its row', async () => {
            render(Page);

            expect(
                await screen.findByRole('slider', { name: /Every message of/ })
            ).toBeInTheDocument();
            expect(queries.getDayMessages).toHaveBeenCalledWith('2024-03-02');
            await waitFor(() => expect(queries.getStoredMessage).toHaveBeenCalledWith(8));
            const row = await screen.findByRole('group', {
                name: 'The message you picked, as Buho stores it',
            });
            expect(row).toHaveTextContent('"text": "Sure"');
            expect(row).toHaveTextContent('5 minutes after the one before');
        });

        it('puts the export’s own figures in the notes', async () => {
            render(Page);

            await waitFor(() => {
                const notes = screen
                    .getAllByText('In your export')
                    .map((label) => fold(label.parentElement?.textContent ?? ''));
                expect(notes.some((note) => note.includes('Buho took Alex for you'))).toBe(true);
                expect(notes.some((note) => /120 messages in 3 chats/.test(note))).toBe(true);
                expect(notes.some((note) => note.includes('2 minutes'))).toBe(true);
            });
            expect(
                fold(screen.getByRole('group', { name: 'An export of a few chats' }).textContent)
            ).toContain('3 chats, 1 of them a group');
        });

        it('lays the gaps out bin by bin', async () => {
            render(Page);
            const gaps = await screen.findByRole('list', {
                name: 'Messages by the silence before them',
            });
            expect(within(gaps).getAllByRole('listitem')).toHaveLength(8);
            expect(within(gaps).getAllByText('is_session_start')).toHaveLength(3);
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            render(Page);
            await waitFor(() => {
                expect(screen.getAllByText('In the sample').length).toBeGreaterThan(0);
            });
            expect(screen.queryByText('In your export')).not.toBeInTheDocument();
        });

        it('says so when none of the messages came from WhatsApp', async () => {
            vi.mocked(queries.getChatsSummary).mockResolvedValue({
                ...SUMMARY,
                chats: 0,
                groups: 0,
                messages: 0,
                kinds: {},
                selves: [],
            });
            vi.mocked(queries.getChatDays).mockResolvedValue([]);
            render(Page);

            expect(
                await screen.findByText(/None of the messages loaded comes from WhatsApp/)
            ).toBeInTheDocument();
            expect(queries.getDayMessages).not.toHaveBeenCalled();
        });

        it('opens another message of the day on a click', async () => {
            render(Page);
            const line = await screen.findByRole('slider', { name: /Every message of/ });
            await waitFor(() => expect(queries.getStoredMessage).toHaveBeenCalledWith(8));
            await fireEvent.keyDown(line, { key: 'ArrowLeft' });
            await waitFor(() => expect(queries.getStoredMessage).toHaveBeenLastCalledWith(7));
        });
    });
});
