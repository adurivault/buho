import { fireEvent, render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { describe, expect, test, vi } from 'vitest';
import type { MessageBasePoint } from '#lib/data/queries/messagesQueries.ts';
import ConversationTimelines from './ConversationTimelines.svelte';

const day = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** `count` messages of one conversation on one day, `sent` of them mine. */
function messages(
    contact: string,
    date: string,
    { count, sent = 0, sender = contact }: { count: number; sent?: number; sender?: string },
    isGroup = false
): MessageBasePoint[] {
    return Array.from({ length: count }, (_, i) => ({
        x: day(date),
        y: 10,
        at: `${date} 10:00:00`,
        matched: true,
        dow: '1',
        year: date.slice(0, 4),
        searchTerm: '',
        searchMask: 0,
        msgIndex: i,
        fNetwork: 'whatsapp',
        fContact: contact,
        fDirection: i < sent ? 'Sent' : 'Received',
        fType: 'text',
        fMediaKind: 'none',
        fReacted: 'No reaction',
        fLength: '≤10',
        text: '',
        reactions: '',
        words: 2,
        chars: 8,
        isGroup,
        fSender: i < sent ? 'Me' : sender,
        emojis: [],
    }));
}

const POINTS = [
    ...messages('Ana', '2022-05-10', { count: 6, sent: 3 }),
    ...messages('Ana', '2023-05-10', { count: 2 }),
    ...messages('Crew', '2021-02-01', { count: 3, sent: 1, sender: 'Bo' }, true),
    ...messages('Crew', '2021-02-01', { count: 1, sender: 'Cy' }, true),
];

const PROPS = {
    points: POINTS,
    domain: [day('2021-01-01'), day('2023-12-31')] as [number, number],
    measure: {
        key: 'messages',
        label: 'Messages',
        of: () => 1,
        format: (value: number) => `${value.toLocaleString()} messages`,
    },
    selected: null,
    onSelect: () => {},
};

const rows = () => screen.getAllByRole('button', { name: /written by you/ });
const names = () => rows().map((row) => row.querySelector('.text')?.textContent);

describe('ConversationTimelines', () => {
    test('says of each conversation what it adds up to and how much is mine', () => {
        render(ConversationTimelines, { props: PROPS });
        expect(rows().map((row) => row.getAttribute('aria-label'))).toEqual([
            'Ana: 8 messages, 38% written by you',
            'Crew (group): 4 messages, 25% written by you',
        ]);
    });

    test('draws a strip only where there were messages', () => {
        render(ConversationTimelines, { props: PROPS });
        const [ana, crew] = rows();
        const stretches = (row: HTMLElement) =>
            [...row.querySelectorAll('path')].flatMap((path) =>
                [...path.getAttribute('d')!.matchAll(/M([\d.]+),0H([\d.]+)/g)].map(
                    ([, from, to]) => [Number(from), Number(to)]
                )
            );
        expect(stretches(ana)).toHaveLength(2);
        expect(stretches(crew)).toHaveLength(1);
        // Early 2021 is at the start of the three years, May 2022 near the middle.
        expect(stretches(crew)[0][0]).toBeLessThan(100);
        expect(stretches(ana).some(([from, to]) => from > 350 && to < 550)).toBe(true);
    });

    test('puts the conversation that started first on top when asked to', async () => {
        render(ConversationTimelines, { props: PROPS });
        expect(names()).toEqual(['Ana', 'Crew']);

        await fireEvent.click(screen.getByRole('button', { name: 'Oldest' }));
        expect(names()).toEqual(['Crew', 'Ana']);

        await fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
        expect(names()).toEqual(['Ana', 'Crew']);
    });

    test('names the people of a group on hover', async () => {
        const { container } = render(ConversationTimelines, { props: PROPS });
        await fireEvent.pointerMove(rows()[1]);
        expect(screen.getByText('4 messages · 25% written by you')).toBeInTheDocument();
        expect(screen.getByText('Bo 50%, Cy 25%')).toBeInTheDocument();

        await fireEvent.pointerLeave(container.querySelector('.table')!);
        expect(screen.queryByText('Bo 50%, Cy 25%')).not.toBeInTheDocument();
    });

    test('opens a conversation, and closes the one already open', async () => {
        const onSelect = vi.fn();
        render(ConversationTimelines, { props: { ...PROPS, selected: 'Ana', onSelect } });
        const [ana, crew] = rows();
        expect(ana).toHaveAttribute('aria-pressed', 'true');

        await fireEvent.click(ana);
        expect(onSelect).toHaveBeenLastCalledWith(null);
        await fireEvent.click(crew);
        expect(onSelect).toHaveBeenLastCalledWith('Crew');
    });

    test('says so when nothing is left', () => {
        render(ConversationTimelines, { props: { ...PROPS, points: [] } });
        expect(screen.getByText('Nothing matches the current filters.')).toBeInTheDocument();
    });
});
