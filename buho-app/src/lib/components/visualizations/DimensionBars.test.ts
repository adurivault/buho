import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBars } from '#lib/explorer/numeric.ts';
import type { NumericRange } from '#lib/types/filters.ts';
import DimensionBars from './DimensionBars.svelte';

const onSelect = vi.fn<(range: NumericRange | null) => void>();

/** Five years, 100 px wide: a bar every 20 px. */
function setup(
    props: Partial<{ range: NumericRange | null; colors: string[] | null; missing: number }> = {}
) {
    const { container } = render(DimensionBars, {
        title: 'Year',
        filterKey: 'year',
        histogram: {
            bars: buildBars([2020, 2024]),
            amounts: [1, 4, 2, 0, 3],
            missing: props.missing ?? 0,
        },
        format: { format: String },
        missingLabel: 'undated',
        size: 80,
        formatValue: (amount: number) => `${amount} photos`,
        range: props.range ?? null,
        onSelect,
        colors: props.colors ?? null,
        onToggleColorBy: () => {},
    });
    const plot = container.querySelector<HTMLElement>('.plot')!;
    plot.getBoundingClientRect = () => new DOMRect(0, 0, 100, 60);
    return { plot, bars: [...container.querySelectorAll<HTMLElement>('.bar')] };
}
const at = (bar: number) => ({ clientX: bar * 20 + 10, button: 0, pointerId: 1 });

beforeEach(() => onSelect.mockClear());

describe('DimensionBars', () => {
    it('draws a bar per year, against the tallest', () => {
        const { bars } = setup();
        expect(bars.map((bar) => bar.style.height)).toEqual(['25%', '100%', '50%', '0%', '75%']);
    });

    it('keeps the bar clicked, and lets it go on a second click', async () => {
        const { plot } = setup();
        await fireEvent.pointerDown(plot, at(1));
        await fireEvent.pointerUp(plot, at(1));
        expect(onSelect).toHaveBeenLastCalledWith({ min: 2021, max: 2022 });

        const again = setup({ range: { min: 2021, max: 2022 } });
        await fireEvent.pointerDown(again.plot, at(1));
        await fireEvent.pointerUp(again.plot, at(1));
        expect(onSelect).toHaveBeenLastCalledWith(null);
    });

    it('keeps every bar a drag crosses, whichever way it goes', async () => {
        const { plot } = setup({ range: { min: 2021, max: 2024 } });
        await fireEvent.pointerDown(plot, at(3));
        await fireEvent.pointerMove(plot, at(1));
        expect(screen.getByText('2021–2023')).toBeInTheDocument();
        await fireEvent.pointerUp(plot, at(1));
        expect(onSelect).toHaveBeenLastCalledWith({ min: 2021, max: 2024 });
    });

    it('fades the bars outside the range', () => {
        const { bars } = setup({ range: { min: 2021, max: 2023 } });
        expect(bars.map((bar) => bar.classList.contains('out'))).toEqual([
            true,
            false,
            false,
            true,
            true,
        ]);
    });

    it('says what a bar holds, and what has no reading', async () => {
        const { plot } = setup({ missing: 7 });
        await fireEvent.pointerMove(plot, at(4));
        expect(screen.getByText('2024')).toBeInTheDocument();
        expect(screen.getByText('3 photos')).toBeInTheDocument();
        expect(screen.getByText('7 photos undated')).toBeInTheDocument();
    });

    it('takes the constellation’s colours while it paints it', () => {
        const colors = ['#111111', '#222222', '#333333', '#444444', '#555555'];
        const { bars } = setup({ colors });
        expect(bars[1].style.background).toBe('rgb(34, 34, 34)');
        expect(screen.getByRole('radio', { name: /by Year/ })).toBeChecked();
    });
});
