import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Guide from './MessagesGuide.svelte';
import type { GuideNetwork } from '#lib/data/queries/messagesGuideQueries.ts';

const state = vi.hoisted(() => ({
    messages: false,
    sample: false,
    networks: [] as Array<{ network: string; messages: number }>,
}));

/** The guide of one service, WhatsApp's unless told otherwise. */
const renderGuide = (source: GuideNetwork = 'whatsapp') => render(Guide, { props: { source } });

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
        get messagesSummary() {
            return state.networks;
        },
    },
}));

// The constellation draws on a canvas jsdom does not have; the year strips draw real SVG.
vi.mock('#lib/components/visualizations/ConstellationChart.svelte', () => ({
    default: () => {},
}));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));
vi.mock('#lib/visualizations/d3/weekHour.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/visualizations/d3/weekHour.ts')>()),
    weekHourChart: vi.fn(() => document.createElement('div')),
}));

vi.mock('#lib/data/queries/messagesGuideQueries.ts', () => ({
    getChatsSummary: vi.fn(),
    getChatRanking: vi.fn(),
    getChatWeekHours: vi.fn(),
    getChatDays: vi.fn(),
    getChatPoints: vi.fn().mockResolvedValue([]),
    getDayMessages: vi.fn(),
    getGapBins: vi.fn(),
    getReplyTimes: vi.fn(),
    getReactionRanking: vi.fn().mockResolvedValue([]),
}));

import * as queries from '#lib/data/queries/messagesGuideQueries.ts';
import { weekHourChart } from '#lib/visualizations/d3/weekHour.ts';
import type { ChatsSummary, DayMessage } from '#lib/data/queries/messagesGuideQueries.ts';

const STEP_TITLES = ['One line per message', 'Chats and conversations', 'From one day to years'];

/** Meta's export is a folder per chat, so its guides open on one. */
const META_STEP_TITLES = ['One folder per chat', ...STEP_TITLES.slice(1)];

const SUMMARY: ChatsSummary = {
    chats: 3,
    groups: 1,
    messages: 120,
    days: 2,
    spanDays: 2,
    firstDate: '2024-03-01',
    lastDate: '2024-03-02',
    words: 900,
    conversations: 14,
    startedByYou: 7,
    kinds: { text: 100, media: 12, link: 6, placeholder: 2 },
    media: {},
    reactions: 0,
    reacted: 0,
    unsent: 2,
    selves: ['Alex'],
};

const message = (overrides: Partial<DayMessage>): DayMessage => ({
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
const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a step, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

describe('WhatsApp guide', () => {
    beforeEach(() => {
        state.messages = false;
        state.sample = false;
        state.networks = [];
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('before any export is loaded', () => {
        it('reads as an article: a title, then every step in order', () => {
            renderGuide();

            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a WhatsApp chat export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('shows the lines as a phone writes them, the notice faded', () => {
            renderGuide();
            const chat = screen.getByRole('group', { name: 'A few minutes of a chat' });
            expect(chat).toHaveTextContent('01/03/2024, 14:36 - Alex: <Media omitted>');
            expect(within(chat).getByText('A notice from WhatsApp, not a message')).toHaveClass(
                'muted'
            );
        });

        it('quotes no figure from an export it has not seen, only places for them', () => {
            renderGuide();

            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(prose('messages-file')).toContain(
                'Each chat is exported on its own, as a text file'
            );
            expect(queries.getChatsSummary).not.toHaveBeenCalled();
        });

        it('points on to the Explorer and the Others page', () => {
            renderGuide();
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
            vi.mocked(queries.getChatRanking).mockResolvedValue([
                { chat: 'Sam', isGroup: false, messages: 80, sent: 40 },
                { chat: 'Climbing club', isGroup: true, messages: 40, sent: 10 },
            ]);
            vi.mocked(queries.getChatWeekHours).mockImplementation(async (_network, direction) =>
                direction === 'sent'
                    ? [{ dow: 0, hour: 21, messages: 30 }]
                    : [{ dow: 1, hour: 12, messages: 50 }]
            );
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
                message({}),
                message({ minute: 545, sender: 'Alex', direction: 'sent' }),
            ]);
        });

        it('opens a full day and lays its messages on a line', async () => {
            renderGuide();

            expect(
                await screen.findByRole('slider', { name: /Every message of/ })
            ).toBeInTheDocument();
            expect(queries.getDayMessages).toHaveBeenCalledWith('whatsapp', '2024-03-02');
            expect(queries.getChatsSummary).toHaveBeenCalledWith('whatsapp', undefined);
        });

        it('puts the export’s own figures inside the sentences, in colour', async () => {
            renderGuide();

            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /covers 120 messages \(in 3 chats, 900 words\) over 2 days, between/
                )
            );
            expect(prose('messages-file')).toContain(
                'the name found in the most chats is taken as yours: Alex.'
            );
            expect(prose('messages-file')).toContain(
                '<Media omitted> (12 here), and a deleted message is kept as “This message was deleted” (2 here).'
            );
            expect(prose('messages-chats')).toContain('3 here, 1 of them a group.');
            expect(prose('messages-chats')).toContain(
                'The busiest, “Sam”, has 80 messages, 50% of them yours.'
            );
            expect(prose('messages-chats')).toContain('14 conversations in all,');
            expect(prose('messages-chats')).toContain('started by you.');
            expect(prose('messages-chats')).toContain('Half of your replies take under 2 minutes');
            expect(prose('messages-days')).toContain('2 messages on the day shown.');
            expect(prose('messages-days')).toContain(
                'you write most on Sundays around 21:00, the others on Mondays around 12:00.'
            );
            expect(prose('messages-days')).toContain('here to');
            expect(prose('messages-days')).toContain('has 100 messages.');
        });

        it('says so when both sides write most at the same hour', async () => {
            vi.mocked(queries.getChatWeekHours).mockResolvedValue([
                { dow: 1, hour: 20, messages: 30 },
            ]);
            renderGuide();
            await waitFor(() =>
                expect(prose('messages-days')).toContain(
                    'you write most on Mondays around 20:00, and so do the others.'
                )
            );
        });

        it('ranks the chats, the reader’s share beside each', async () => {
            renderGuide();
            const chats = await screen.findByRole('list', { name: 'Chats by messages' });
            expect(within(chats).getByText('Sam')).toBeInTheDocument();
            expect(within(chats).getByText(/group ·/)).toBeInTheDocument();
        });

        it('draws the week of one side when asked', async () => {
            renderGuide();
            await screen.findByRole('button', { name: 'Yours' });
            vi.mocked(weekHourChart).mockClear();
            await fireEvent.click(screen.getByRole('button', { name: 'Yours' }));
            await waitFor(() => expect(weekHourChart).toHaveBeenCalled());
            const [cells] = vi.mocked(weekHourChart).mock.calls.at(-1)!;
            expect(cells).toEqual([{ dow: 0, hour: 21, value: 30 }]);
        });

        it('lays the gaps out bin by bin', async () => {
            renderGuide();
            const gaps = await screen.findByRole('list', {
                name: 'Messages by the silence before them',
            });
            expect(within(gaps).getAllByRole('listitem')).toHaveLength(8);
            expect(within(gaps).getAllByText('new conversation')).toHaveLength(3);
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            renderGuide();
            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /It reads the sample, invented chats\./
                )
            );
        });

        it('says so when none of the messages came from WhatsApp, and where they are', async () => {
            state.networks = [{ network: 'messenger', messages: 120 }];
            vi.mocked(queries.getChatsSummary).mockResolvedValue({
                ...SUMMARY,
                chats: 0,
                messages: 0,
                kinds: {},
                selves: [],
            });
            vi.mocked(queries.getChatDays).mockResolvedValue([]);
            renderGuide();

            await waitFor(() =>
                expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                    'None of the messages loaded comes from WhatsApp, so the figures here stay empty: yours are in the guide for Messenger.'
                )
            );
            expect(
                within(document.querySelector('.lede')!).getByRole('link', { name: 'Messenger' })
            ).toHaveAttribute('href', '/messages/guide/messenger');
            expect(queries.getDayMessages).not.toHaveBeenCalled();
        });
    });
});

describe('the guides by service', () => {
    beforeEach(() => {
        state.messages = false;
        state.sample = false;
        state.networks = [];
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('offers one guide per service, the one on screen marked', () => {
        renderGuide('messenger');
        const picker = screen.getByRole('navigation', { name: 'Guides by service' });
        expect(
            within(picker)
                .getAllByRole('link')
                .map((link) => [link.textContent?.trim(), link.getAttribute('href')])
        ).toEqual([
            ['WhatsApp', '/messages/guide/whatsapp'],
            ['Messenger', '/messages/guide/messenger'],
            ['Instagram', '/messages/guide/instagram'],
        ]);
        expect(within(picker).getByRole('link', { current: 'page' })).toHaveTextContent(
            'Messenger'
        );
    });

    it('says beside each service how many of its messages are loaded', async () => {
        state.messages = true;
        state.networks = [
            { network: 'whatsapp', messages: 1200 },
            { network: 'instagram', messages: 30 },
        ];
        vi.mocked(queries.getChatsSummary).mockResolvedValue(SUMMARY);
        renderGuide();
        const picker = screen.getByRole('navigation', { name: 'Guides by service' });
        expect(
            fold(within(picker).getByRole('link', { name: /Instagram/ }).textContent).trim()
        ).toBe('Instagram 30');
        expect(
            fold(within(picker).getByRole('link', { name: /Messenger/ }).textContent).trim()
        ).toBe('Messenger');
    });

    describe('Messenger, before any export', () => {
        it('reads as its own article, opening on a chat’s folder', () => {
            renderGuide('messenger');
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Messenger export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(META_STEP_TITLES);
        });

        it('shows a message as the JSON spells it, its accents garbled', () => {
            renderGuide('messenger');
            const listing = screen.getByRole('group', { name: 'A message of a chat file' });
            expect(listing).toHaveTextContent('"content": "Coffee at the caf\\u00c3\\u00a9?",');
            expect(prose('messages-file')).toContain('é as Ã©');
            expect(prose('messages-file')).not.toContain('text file');
        });

        it('says what Messenger leaves to a download of its own', () => {
            renderGuide('messenger');
            expect(prose('messages-days')).toContain(
                'Since December 2023, Messenger encrypts personal chats end to end'
            );
            expect(prose('messages-days')).not.toContain('restoring a backup');
        });

        it('quotes no figure, only places for them', () => {
            renderGuide('messenger');
            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(prose('messages-file')).toContain(
                'And every reaction is there, with who gave it:'
            );
            expect(queries.getChatsSummary).not.toHaveBeenCalled();
        });
    });

    describe('Instagram', () => {
        it('has its own title, and no word of Messenger’s encryption', () => {
            renderGuide('instagram');
            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'Inside an Instagram messages export',
                })
            ).toBeInTheDocument();
            expect(fold(document.querySelector('.lede')?.textContent)).toContain(
                'your chats in direct messages'
            );
            expect(prose('messages-days')).not.toContain('December 2023');
        });
    });

    describe('Messenger, with an export', () => {
        beforeEach(() => {
            state.messages = true;
            state.networks = [{ network: 'messenger', messages: 120 }];
            vi.mocked(queries.getChatsSummary).mockResolvedValue({
                ...SUMMARY,
                kinds: { text: 96, media: 15, link: 6, placeholder: 3 },
                media: { photo: 12, voice: 3 },
                reactions: 40,
                reacted: 30,
                unsent: 3,
                selves: ['Alex Example'],
            });
            vi.mocked(queries.getChatRanking).mockResolvedValue([
                { chat: 'Sam', isGroup: false, messages: 120, sent: 60 },
            ]);
            vi.mocked(queries.getChatWeekHours).mockResolvedValue([]);
            vi.mocked(queries.getChatDays).mockResolvedValue([
                { date: '2024-03-01', messages: 120 },
            ]);
            vi.mocked(queries.getGapBins).mockResolvedValue([]);
            vi.mocked(queries.getReplyTimes).mockResolvedValue({
                mine: [],
                theirs: [],
                myMedianSeconds: null,
                theirMedianSeconds: null,
            });
            vi.mocked(queries.getDayMessages).mockResolvedValue([]);
            vi.mocked(queries.getReactionRanking).mockResolvedValue([
                { emoji: '❤', onYours: 20, onTheirs: 10 },
                { emoji: '😆', onYours: 2, onTheirs: 8 },
            ]);
        });

        it('reads Messenger’s rows, and counts what a message holds besides text', async () => {
            renderGuide('messenger');
            await waitFor(() =>
                expect(prose('messages-file')).toContain(
                    'here, 12 photos, 3 voice messages and 6 links.'
                )
            );
            expect(queries.getChatsSummary).toHaveBeenCalledWith('messenger', undefined);
            expect(queries.getReactionRanking).toHaveBeenCalledWith(
                'messenger',
                undefined,
                undefined
            );
            expect(prose('messages-file')).toContain('marked is_unsent (3 here).');
            expect(prose('messages-file')).toContain('40 here, on 25% of the messages.');
            expect(prose('messages-file')).toContain('taken as yours: Alex Example.');
            expect(prose('messages-days')).toContain('The last message here is from');
        });

        it('ranks the reactions, the share on the reader’s messages beside each', async () => {
            renderGuide('messenger');
            const list = await screen.findByRole('list', { name: 'Reactions by use' });
            expect(within(list).getByText('❤')).toBeInTheDocument();
            expect(within(list).getByText('67% on yours')).toBeInTheDocument();
        });
    });
});
