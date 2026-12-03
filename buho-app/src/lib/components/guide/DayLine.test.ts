import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import DayLine from './DayLine.svelte';

describe('DayLine', () => {
    it('draws marks whose ids repeat, without throwing', () => {
        // Ids are for picking; a real day can hand over the same one twice.
        const marks = [
            { id: 'same', start: 480, title: 'A' },
            { id: 'same', start: 480, title: 'B' },
            { id: 'other', start: 600, end: 604, title: 'C' },
        ];
        const { container } = render(DayLine, { marks, label: 'A day' });
        expect(container.querySelectorAll('rect.mark')).toHaveLength(3);
    });

    it('walks the marks in time order with the arrow keys, picking as it goes', async () => {
        const onSelect = vi.fn();
        render(DayLine, {
            marks: [
                { id: 'late', start: 900, title: '15:00' },
                { id: 'early', start: 480, title: '08:00' },
            ],
            label: 'A day',
            onSelect,
        });
        const line = screen.getByRole('slider', { name: 'A day' });
        await fireEvent.keyDown(line, { key: 'ArrowRight' });
        expect(onSelect).toHaveBeenLastCalledWith('early');
        await fireEvent.keyDown(line, { key: 'ArrowRight' });
        expect(onSelect).toHaveBeenLastCalledWith('late');
    });
});
