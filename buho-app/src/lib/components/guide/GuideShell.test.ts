import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DateRange } from '#lib/data/queries/common.ts';
import {
    coverage,
    figures,
    fold,
    loadRows,
    placeholders,
    useGuidePage,
} from '#lib/guide/page.testutil.ts';
import { guidesOf } from '#lib/guide/guides.ts';
import GuideShell from './GuideShell.fixture.svelte';

/**
 * What every guide does whatever its export: what it shows before, while and
 * after it is read, and through a window. The pages' own tests keep to their
 * figures and their sentences.
 */
const history = vi.fn();
const total = vi.fn();
const lede = () => fold(document.querySelector('.lede')?.textContent);
const renderGuide = () => render(GuideShell, { history, total });

useGuidePage();
beforeEach(() => {
    history.mockResolvedValue([
        { date: '2024-03-01', value: 20 },
        { date: '2024-03-02', value: 100 },
        { date: '2024-03-03', value: 30 },
    ]);
    total.mockImplementation(async (range?: DateRange) => (range ? 120 : 150));
});

describe('before any export', () => {
    it('reads as an article, a place held for each figure', () => {
        renderGuide();
        expect(document.title).toMatch(/^Spotify streaming history, explained/);
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
            'Inside a Spotify streaming history'
        );
        expect(
            screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
        ).toEqual(['The first part', 'The second part']);
        expect(lede()).toBe("Every play is in it. Let's explore what's in it.");
        expect(figures()).toHaveLength(0);
        expect(placeholders().length).toBeGreaterThan(1);
        expect(total).not.toHaveBeenCalled();
    });

    it('draws the invented examples, and offers the sample for the rest', () => {
        renderGuide();
        expect(screen.getByText('An invented half hour')).toBeInTheDocument();
        expect(screen.getAllByText(/^Drawn from your export/)).toHaveLength(2);
        expect(screen.getAllByRole('button', { name: 'Draw it with the sample' })).toHaveLength(2);
    });

    it('lists the guides of the module, the one on screen marked', () => {
        renderGuide();
        const picker = screen.getByRole('navigation', { name: 'Guides by source' });
        expect(
            within(picker)
                .getAllByRole('link')
                .map((link) => link.getAttribute('href'))
        ).toEqual(guidesOf('listening').map(({ id }) => `/listening/guide/${id}`));
        expect(within(picker).getByRole('link', { current: 'page' })).toHaveTextContent('Spotify');
    });
});

describe('with an export', () => {
    it('puts its figures inside the sentences', async () => {
        loadRows('listening', { spotify: 1200, deezer: 30 });
        renderGuide();
        await waitFor(() => expect(screen.getByText(/There are/)).toHaveTextContent('150 of them'));
        expect(placeholders()).toHaveLength(0);
        expect(coverage()).toMatch(/covers 150 plays over 3 days, between/);
        expect(screen.getByText('This export has none.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /sample/ })).toBeNull();
        expect(fold(screen.getByRole('link', { name: /Deezer/ }).textContent)).toBe('Deezer 30');
    });

    it('opens a full day and steps among those there are', async () => {
        loadRows('listening', { spotify: 150 });
        renderGuide();
        const next = await screen.findByRole('button', { name: 'Next day' });
        expect(document.querySelector('.day-picker')).toHaveTextContent('2');
        await fireEvent.click(next);
        expect(next).toBeDisabled();
    });

    it('reads again through the window picked at the top', async () => {
        loadRows('listening', { spotify: 150 });
        renderGuide();
        const end = await screen.findByRole('slider', { name: 'End of the period' });
        await fireEvent.keyDown(end, { key: 'ArrowLeft' });
        await waitFor(() => expect(screen.getByText(/There are/)).toHaveTextContent('120 of them'));
        expect(total).toHaveBeenLastCalledWith({ startDate: '2024-03-01', endDate: '2024-03-02' });

        await fireEvent.click(screen.getByRole('button', { name: 'Whole export' }));
        await waitFor(() => expect(screen.getByText(/There are/)).toHaveTextContent('150 of them'));
        expect(total).toHaveBeenCalledTimes(3);
    });

    it('says when a window holds nothing', async () => {
        total.mockImplementation(async (range?: DateRange) => (range ? 0 : 150));
        loadRows('listening', { spotify: 150 });
        renderGuide();
        const end = await screen.findByRole('slider', { name: 'End of the period' });
        await fireEvent.keyDown(end, { key: 'ArrowLeft' });
        expect(await screen.findAllByText('Nothing in the period picked above.')).toHaveLength(2);
        expect(lede()).not.toContain('None of');
        expect(screen.getByRole('button', { name: 'Whole export' })).toBeInTheDocument();
    });

    it('says when it could not be read, rather than waiting for ever', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        total.mockRejectedValue(new Error('no such column'));
        loadRows('listening', { spotify: 150 });
        renderGuide();
        expect(await screen.findAllByText('Your export couldn’t be read.')).toHaveLength(2);
        expect(log).toHaveBeenCalled();
        log.mockRestore();
    });

    it('says when it is the sample that is read', async () => {
        loadRows('listening', { spotify: 150 }, { sample: true });
        renderGuide();
        await waitFor(() =>
            expect(coverage()).toContain('It reads the sample, an invented history.')
        );
    });
});

describe('with another export only', () => {
    beforeEach(() => {
        history.mockResolvedValue([]);
        total.mockResolvedValue(0);
    });

    it('points to the guides that read it', async () => {
        loadRows('listening', { deezer: 900, lastfm: 10 });
        renderGuide();
        await waitFor(() =>
            expect(lede()).toContain(
                'None of the plays loaded comes from Spotify, so the figures here stay empty: yours are in the guide for Deezer and Last.fm.'
            )
        );
        expect(screen.queryByRole('region', { name: 'Period covered' })).toBeNull();
        expect(screen.getAllByText(/^Drawn once Spotify plays are loaded/)).toHaveLength(2);
    });
});
