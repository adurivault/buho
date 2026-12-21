import { fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import ExplorerPanels from './ExplorerPanels.svelte';
import { explorerPanels, resetPanels, togglePanel } from '#lib/stores/explorerPanels.svelte.ts';

const text = (content: string) => createRawSnippet(() => ({ render: () => `<p>${content}</p>` }));

const props = {
    module: 'activity' as const,
    label: 'Explorer layout',
    rightName: 'treemap',
    rightWidth: '20rem',
    left: text('Points'),
    right: text('Tiles'),
};

const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));

describe('ExplorerPanels', () => {
    beforeEach(() => resetPanels());

    it('offers to fold either half', () => {
        render(ExplorerPanels, { props });
        expect(names()).toEqual(['Hide the timeline', 'Hide the treemap']);
    });

    it.each([
        ['left', 'timeline'],
        ['right', 'treemap'],
    ])('folds the %s half and brings it back', async (side, name) => {
        render(ExplorerPanels, { props });
        const grid = screen.getByRole('region', { name: 'Explorer layout' });

        const button = screen.getByRole('button', { name: `Hide the ${name}` });
        button.focus();
        await fireEvent.click(button);
        expect(grid).toHaveAttribute('data-folded', side);
        expect(names()).toEqual([`Show the ${name}`]);
        // The same button undoes it, so the keyboard does not lose its place.
        expect(screen.getByRole('button')).toHaveFocus();

        await fireEvent.click(screen.getByRole('button'));
        expect(grid).not.toHaveAttribute('data-folded');
        expect(names()).toHaveLength(2);
    });

    it('keeps a folded half mounted, so its zoom and scroll survive', () => {
        togglePanel('activity', 'left');
        render(ExplorerPanels, { props });
        expect(screen.getByText('Points')).toBeInTheDocument();
        expect(screen.getByText('Tiles')).toBeInTheDocument();
    });

    it('folds one module without touching the others, and holds it across visits', () => {
        togglePanel('activity', 'left');
        expect(explorerPanels.folded('messages')).toBeNull();

        const { unmount } = render(ExplorerPanels, { props });
        unmount();
        render(ExplorerPanels, { props });
        expect(names()).toEqual(['Show the timeline']);
    });
});
