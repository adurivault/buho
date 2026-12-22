import { createEvent, fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
import GuidePeriodPicker from './GuidePeriodPicker.svelte';

/** Ten days, one step the first, two the second… */
const DAYS = Array.from({ length: 10 }, (_, index) => ({
    date: `2024-03-${String(index + 1).padStart(2, '0')}`,
    value: index + 1,
}));

let period: GuidePeriod;

function open(days = DAYS, sample?: string) {
    period = new GuidePeriod();
    const { container } = render(GuidePeriodPicker, {
        props: {
            period,
            days,
            unit: { one: 'step', many: 'steps' },
            sample,
            trackId: 'test-guide',
        },
    });
    const track = container.querySelector<HTMLElement>('.track');
    // A bar every ten pixels.
    if (track) track.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
    return { container, track: track! };
}

/** jsdom has no PointerEvent: a mouse event by its name carries what is read. */
async function pointer(
    node: Element,
    type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
    clientX = 0
) {
    const event = createEvent[type](node, { button: 0 });
    Object.defineProperties(event, {
        clientX: { value: clientX },
        button: { value: 0 },
        pointerId: { value: 1 },
    });
    await fireEvent(node, event);
}

const sentence = () =>
    (document.querySelector('.live')?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('GuidePeriodPicker', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
    });

    it('holds the places of the figures before there is an export', () => {
        open([]);
        expect(sentence()).toBe('This analysis covers … steps over … days, between … and ….');
        expect(screen.queryByRole('slider')).toBeNull();
    });

    it('says how much of what, over which days', () => {
        const { container } = open();
        expect(sentence()).toBe(
            'This analysis covers 55 steps over 10 days, between 2024-03-01 and 2024-03-10.'
        );
        expect(container.querySelectorAll('rect')).toHaveLength(10);
    });

    it('says when it reads the sample', () => {
        open(DAYS, 'an invented watch');
        expect(sentence()).toContain('It reads the sample, an invented watch.');
    });

    it('moves the sentence with a handle, and the window once it is let go', async () => {
        const { track } = open();
        await pointer(screen.getByRole('slider', { name: 'Start of the period' }), 'pointerDown');
        await pointer(track, 'pointerMove', 75);
        expect(sentence()).toContain('covers 27 steps over 3 days');
        expect(period.range).toBeUndefined();
        await pointer(track, 'pointerUp', 75);
        expect(period.range).toEqual({ startDate: '2024-03-08', endDate: '2024-03-10' });
    });

    it('draws a window on the bars, then slides it without resizing it', async () => {
        const { track } = open();
        await pointer(track, 'pointerDown', 45);
        await pointer(track, 'pointerMove', 25);
        await pointer(track, 'pointerUp', 25);
        expect(period.range).toEqual({ startDate: '2024-03-03', endDate: '2024-03-05' });

        await pointer(track, 'pointerDown', 35);
        await pointer(track, 'pointerMove', 99);
        await pointer(track, 'pointerUp', 99);
        expect(period.range).toEqual({ startDate: '2024-03-08', endDate: '2024-03-10' });
    });

    it('leaves the window alone when a touch turns into a scroll', async () => {
        const { track } = open();
        await pointer(track, 'pointerDown', 45);
        await pointer(track, 'pointerCancel');
        expect(period.range).toBeUndefined();
        expect(sentence()).toContain('55 steps');
    });

    it('answers to the keyboard, and never crosses its handles', async () => {
        open();
        const start = screen.getByRole('slider', { name: 'Start of the period' });
        const end = screen.getByRole('slider', { name: 'End of the period' });
        await fireEvent.keyDown(end, { key: 'Home' });
        expect(period.range).toEqual({ startDate: '2024-03-01', endDate: '2024-03-01' });
        await fireEvent.keyDown(start, { key: 'ArrowRight' });
        expect(period.range).toEqual({ startDate: '2024-03-01', endDate: '2024-03-01' });
        await fireEvent.keyDown(end, { key: 'End' });
        expect(period.range).toBeUndefined();
    });

    it('goes back to the whole export', async () => {
        open();
        await fireEvent.keyDown(screen.getByRole('slider', { name: 'Start of the period' }), {
            key: 'ArrowRight',
        });
        await fireEvent.click(screen.getByRole('button', { name: 'Whole export' }));
        expect(period.range).toBeUndefined();
    });
});
