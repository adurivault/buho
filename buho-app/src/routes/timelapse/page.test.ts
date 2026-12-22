import { fireEvent, render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import TimelapsePage from './+page.svelte';
import { calendarStore } from '#lib/stores/calendarStore.svelte.ts';
import { dataStore } from '#lib/stores/dataStore.svelte.ts';
import { DAY_MS, dayMs, formatMonth } from '#lib/utils/dates.ts';
import type { TimelapseRows } from '#lib/calendar/timelapse.ts';

vi.mock('$app/state', () => ({
    page: { url: new URL('http://localhost/timelapse'), route: { id: '/timelapse' } },
}));

const getTimelapseRows = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/queries/timelapseQueries.ts', () => ({
    getTimelapseRows,
    getTimelapsePath: async () => ({ time: [], lon: [], lat: [] }),
}));

const ROWS: TimelapseRows = {
    coverage: {
        messages: { first: '2024-01-01', last: '2024-03-31' },
        positions: { first: '2024-03-01', last: '2024-03-31' },
    },
    amounts: {
        messages: [
            { date: '2024-01-01', value: 4 },
            { date: '2024-03-31', value: 6 },
        ],
        km: [{ date: '2024-03-01', value: 12 }],
    },
    tallies: {
        conversations: {
            day: ['2024-01-01', '2024-03-31', '2024-03-31'].map((day) => dayMs(day) / DAY_MS),
            name: [0, 0, 1],
            value: [4, 5, 1],
            labels: ['Sam', 'Ada'],
        },
    },
    sent: [2, 2, 0],
    hours: {
        messages: { day: [dayMs('2024-01-01') / DAY_MS], name: [9], value: [4], labels: [] },
    },
};

const counter = (name: string | RegExp) => screen.getByRole('button', { name });
const seek = (value: number) =>
    fireEvent.input(screen.getByRole('slider', { name: 'Day' }), { target: { value } });

describe('timelapse page', () => {
    beforeEach(() => {
        getTimelapseRows.mockResolvedValue(ROWS);
        // The clock is not run here: the frames never come.
        vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    });

    afterEach(() => {
        dataStore.reset();
        calendarStore.reset();
        vi.restoreAllMocks();
    });

    test('welcomes with the drop zone and the demo when nothing is loaded', () => {
        render(TimelapsePage);

        expect(
            screen.getByRole('heading', { name: 'Your history day after day' })
        ).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Load demo data' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Timelapse' })).toHaveAttribute(
            'aria-current',
            'page'
        );
        expect(getTimelapseRows).not.toHaveBeenCalled();
    });

    test('starts on the first day, playing, with the modules still to come greyed', async () => {
        dataStore.loaded.messages = true;
        render(TimelapsePage);

        expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();
        expect(screen.getByText(formatMonth('2024-01-01'))).toBeInTheDocument();
        expect(counter('1 conversation 1 in 30 days')).toBeVisible();
        expect(counter(`— travelled Starts ${formatMonth('2024-03-01')}`)).toBeVisible();
    });

    test('shows a tile for each thing there is to draw, and no other', async () => {
        dataStore.loaded.messages = true;
        render(TimelapsePage);
        await screen.findByRole('button', { name: 'Pause' });

        const tiles = screen.getAllByRole('region').map((tile) => tile.getAttribute('aria-label'));
        expect(tiles).toEqual([
            'Hours of the day',
            'Conversations',
            'Day by day',
            'One against the other',
        ]);
    });

    test('the counters add up from the start, beside the days counted', async () => {
        dataStore.loaded.messages = true;
        render(TimelapsePage);
        await screen.findByRole('button', { name: 'Pause' });

        await seek(90);
        // Scrubbing stops the clock, and there is nothing after the last day.
        expect(screen.getByRole('button', { name: 'Play again' })).toBeInTheDocument();
        expect(screen.getByText(formatMonth('2024-03-31'))).toBeInTheDocument();
        expect(counter('10 messages 6 in 30 days')).toBeInTheDocument();

        await fireEvent.click(screen.getByRole('button', { name: 'Since the start' }));
        expect(counter('10 messages')).toBeInTheDocument();
        expect(counter('2 conversations')).toBeInTheDocument();
    });

    test('a counter picked is the one its module’s curve draws', async () => {
        dataStore.loaded.messages = true;
        render(TimelapsePage);
        await screen.findByRole('button', { name: 'Pause' });

        expect(counter(/^4 messages/)).toHaveAttribute('aria-pressed', 'false');
        await fireEvent.click(counter(/^4 messages/));
        expect(counter(/^4 messages/)).toHaveAttribute('aria-pressed', 'true');
        expect(counter(/conversation/)).toHaveAttribute('aria-pressed', 'false');
    });

    test('the two figures set against each other are the reader’s to pick', async () => {
        dataStore.loaded.messages = true;
        render(TimelapsePage);
        await screen.findByRole('button', { name: 'Pause' });

        const across = screen.getByRole('combobox', { name: 'Across' });
        expect(across).toHaveValue('km');
        await fireEvent.change(across, { target: { value: 'messages' } });
        expect(across).toHaveValue('messages');
    });

    test('hands the day shown over to the calendar', async () => {
        dataStore.loaded.messages = true;
        render(TimelapsePage);
        await screen.findByRole('button', { name: 'Pause' });

        await seek(31);
        const link = screen.getByRole('link', { name: 'Open this day in the calendar' });
        link.addEventListener('click', (event) => event.preventDefault());
        await fireEvent.click(link);
        expect(calendarStore.day).toBe('2024-02-01');
    });
});
