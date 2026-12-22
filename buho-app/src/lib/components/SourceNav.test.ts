import { render, screen } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import { describe, expect, test, vi } from 'vitest';
import SourceNav from './SourceNav.svelte';
import { moduleGroup, pagesOnOffer } from '#lib/navigation.ts';

// Mock $app/state — pathname is on the Explore view
vi.mock('$app/state', () => ({
    page: {
        url: new URL('http://localhost/listening/explore'),
        params: {},
        route: { id: '/listening/explore' },
        status: 200,
        error: null,
        data: {},
        form: null,
    },
}));

const group = moduleGroup('listening');

describe('SourceNav', () => {
    test("renders every one of the group's pages with its route", () => {
        render(SourceNav, { group });

        expect(screen.getByRole('navigation', { name: 'Listening pages' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Explore' })).toHaveAttribute(
            'href',
            '/listening/explore'
        );
        expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute(
            'href',
            '/listening/guide'
        );
        expect(screen.getByRole('link', { name: 'More charts' })).toHaveAttribute(
            'href',
            '/listening/others'
        );
    });

    test('marks the current view as active', () => {
        render(SourceNav, { group });

        const exploreLink = screen.getByRole('link', { name: 'Explore' });
        const otherLink = screen.getByRole('link', { name: 'Guide' });

        expect(exploreLink).toHaveClass('active');
        expect(exploreLink).toHaveAttribute('aria-current', 'page');
        expect(otherLink).not.toHaveClass('active');
        expect(otherLink).not.toHaveAttribute('aria-current');
    });

    test('lists only the pages it is given, as for a module that holds nothing', () => {
        render(SourceNav, { group, pages: pagesOnOffer(group, false) });

        expect(screen.getAllByRole('link').map((a) => a.textContent?.trim())).toEqual([
            'Guide',
            'Explore',
        ]);
    });
});
