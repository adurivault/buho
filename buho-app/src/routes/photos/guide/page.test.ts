import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';
import { EXAMPLE_PHOTO } from '#lib/visualizations/photosGuide.ts';

// An invented library: no real picture, place or person.

const state = vi.hoisted(() => ({ loaded: false }));

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return { photos: state.loaded };
        },
        get isLoading() {
            return false;
        },
        get inventory() {
            return state.loaded ? [{ holdings: [{ module: 'photos', rows: 5 }] }] : [];
        },
        files: [],
    },
}));

vi.mock('#lib/stores/photoPreviewsStore.svelte.ts', () => ({
    photoPreviews: { available: false, url: async () => null, forget: () => {} },
}));

vi.mock('#lib/data/queries/photosGuideQueries.ts', () => ({
    getPhotoGuideSummary: vi.fn(),
    getPhotoDays: vi.fn(),
    getStoredPhotoRow: vi.fn(),
    getTopPhotoUuid: vi.fn(),
    getRandomPhotoUuid: vi.fn(),
    getOpened: vi.fn(),
    getFaceSummary: vi.fn(),
    getFaceCard: vi.fn(),
    getOverallSpread: vi.fn(),
    getOverallLadder: vi.fn(),
    getScoreSample: vi.fn(),
    getScoresPresent: vi.fn(),
}));

import * as queries from '#lib/data/queries/photosGuideQueries.ts';

const STEP_TITLES = ['One picture', 'Views and faces', 'Scores'];

beforeEach(() => {
    state.loaded = false;
    vi.mocked(queries.getPhotoGuideSummary).mockResolvedValue({
        photos: 4,
        videos: 1,
        firstDate: '2024-01-05',
        lastDate: '2024-03-02',
    });
    vi.mocked(queries.getPhotoDays).mockResolvedValue([
        { date: '2024-01-05', pictures: 2 },
        { date: '2024-03-02', pictures: 3 },
    ]);
    vi.mocked(queries.getTopPhotoUuid).mockResolvedValue('TOP');
    vi.mocked(queries.getRandomPhotoUuid).mockResolvedValue('RND');
    vi.mocked(queries.getStoredPhotoRow).mockImplementation(async (uuid) => ({
        ...EXAMPLE_PHOTO,
        uuid: `${uuid}-0000-4000-8000-000000000000`,
    }));
    vi.mocked(queries.getOpened).mockResolvedValue({
        counted: 4,
        never: 1,
        top: [{ uuid: 'A', date: '2024-01-05', kind: 'photo', views: 12 }],
    });
    vi.mocked(queries.getFaceSummary).mockResolvedValue({
        faces: 9,
        pictures: 6,
        people: 3,
        named: 1,
    });
    vi.mocked(queries.getFaceCard).mockResolvedValue({
        uuid: 'F',
        asset: 'A',
        date: '2024-01-05',
        centerX: 0.5,
        centerY: 0.5,
        size: 0.1,
        personKey: 'P',
        person: 'Alex Example',
        personFaces: 5,
        attributes: { age: 5, gender: 2 },
        personAges: 2,
        personGenders: 1,
    });
    vi.mocked(queries.getOverallSpread).mockResolvedValue({
        scored: 3,
        median: 0.5,
        counts: [0, 1, 1, 1],
    });
    vi.mocked(queries.getOverallLadder).mockResolvedValue([
        { uuid: 'D', date: '2024-03-02', score: 0.3, below: 0 },
        { uuid: 'A', date: '2024-01-05', score: 0.8, below: 1 },
    ]);
    vi.mocked(queries.getScoresPresent).mockResolvedValue(['pleasant_composition', 'failure']);
    vi.mocked(queries.getScoreSample).mockResolvedValue([
        {
            uuid: 'A',
            date: '2024-01-05',
            year: 2024,
            scores: { pleasant_composition: 0.8, failure: -0.2 },
        },
        { uuid: 'D', date: '2024-03-02', year: 2024, scores: { pleasant_composition: 0.3 } },
    ]);
});

describe('Photos guide, before a library is dropped', () => {
    it('explains the database step by step, in words a search can read', () => {
        render(Page);
        expect(
            screen.getByRole('heading', {
                level: 1,
                name: 'Inside an Apple Photos library',
            })
        ).toBeInTheDocument();
        for (const title of STEP_TITLES) {
            expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
        }
        expect(
            screen.getByText(/The Photos app keeps a database inside your library/)
        ).toBeInTheDocument();
    });

    it('shows an invented picture, marked shown and hidden', () => {
        render(Page);
        const row = screen.getByRole('group', { name: 'An example picture' });
        expect(within(row).getAllByText('Hidden').length).toBeGreaterThan(3);
        expect(within(row).getAllByText('Shown').length).toBeGreaterThan(1);
        expect(screen.getByText('An invented picture')).toBeInTheDocument();
        // The way in is the module's welcome, above the guide.
        expect(screen.queryByText(/to draw them/)).not.toBeInTheDocument();
        expect(screen.queryByText('In your library')).not.toBeInTheDocument();
        expect(queries.getPhotoGuideSummary).not.toHaveBeenCalled();
    });

    it('never names the site in its text', () => {
        const { container } = render(Page);
        expect(container.querySelector('.guide-article')?.textContent).not.toMatch(/Buho/);
    });

    it('prints no value as if it came from a library, only places for them', () => {
        const { container } = render(Page);
        expect(container.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
        const line = container.querySelector('.period .live')!;
        expect(line.querySelectorAll('.guide-value.placeholder')).toHaveLength(6);
        expect(line).toHaveTextContent(
            /covers … pictures\s\(… photos and … videos\) over … days, between … and …\./
        );
    });
});

describe('Photos guide, with a library', () => {
    beforeEach(() => {
        state.loaded = true;
    });

    it("says what the library has at the top, the library's values set apart", async () => {
        const { container } = render(Page);
        const line = container.querySelector('.period .live')!;
        await waitFor(() =>
            expect(line).toHaveTextContent(
                /covers 5 pictures\s\(4 photos and 1 video\) over 2 days, between/
            )
        );
        expect(
            [...line.querySelectorAll('.guide-value')].map((value) => value.textContent)
        ).toHaveLength(6);
        expect(line.querySelectorAll('.placeholder')).toHaveLength(0);
        expect(screen.getByText(/Only the database was dropped/)).toBeInTheDocument();
    });

    it('sets the view counts inside the sentence about them', async () => {
        render(Page);
        const sentence = (await screen.findByText(/shows the count nowhere/)).closest('p')!;
        await waitFor(() =>
            expect(sentence).toHaveTextContent(
                /25\s?% of your pictures have a count of 0, and the highest is 12\./
            )
        );
        expect(sentence.querySelectorAll('.guide-value')).toHaveLength(2);
    });

    it('opens on the picture with the highest score, and shows another on request', async () => {
        render(Page);
        await waitFor(() =>
            expect(
                screen.getByRole('group', { name: 'This picture, as the database stores it' })
            ).toBeInTheDocument()
        );
        expect(queries.getStoredPhotoRow).toHaveBeenCalledWith('TOP');
        expect(screen.getByText(/with the highest overall score/)).toBeInTheDocument();

        await fireEvent.click(screen.getByRole('button', { name: 'Another picture' }));
        await waitFor(() => expect(queries.getStoredPhotoRow).toHaveBeenCalledWith('RND'));
        expect(screen.getByText(/Below is a picture from your library/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Highest score' })).toBeInTheDocument();
    });

    it('counts the faces and shows one face with the guesses about it', async () => {
        render(Page);
        const sentence = (await screen.findByText(/The app also looks for faces/)).closest('p')!;
        await waitFor(() =>
            expect(sentence).toHaveTextContent(
                'named or not: 9 faces in 6 pictures here, grouped into 3 people, 1 of them with a name.'
            )
        );
        expect(sentence.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(4);
        const row = screen.getByRole('group', { name: 'This face, as the database stores it' });
        expect(within(row).getByText(/Age: adult/)).toBeInTheDocument();
        const spread = screen.getByText(/Across this person's/);
        expect(spread).toHaveTextContent(
            "Across this person's 5 faces, the app guessed 2 age groups and 1 gender."
        );
        expect(screen.getByText('Alex Example')).toHaveClass('guide-value');
    });

    it('gives the median score in a sentence', async () => {
        render(Page);
        const sentence = (await screen.findByText(/Every picture has an overall score/)).closest(
            'p'
        )!;
        await waitFor(() =>
            expect(sentence).toHaveTextContent(
                /3 pictures have one here, half of them below 0[.,]50\. It is how good/
            )
        );
    });

    it('opens a picture of the wall where it is, without moving the page', async () => {
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        render(Page);
        const orders = await screen.findByRole('group', { name: 'Rank the photos by' });
        expect(within(orders).getByRole('button', { name: 'Composition' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        const wall = screen.getByRole('list', { name: /Photos, highest/ });
        await fireEvent.click(within(wall).getAllByRole('button')[0]);
        const card = await screen.findByRole('dialog');
        // The photo's value and place on the score the wall is sorted by.
        expect(within(card).getByText('Composition').parentElement).toHaveTextContent(
            /0[.,]800 · 1st/
        );
        expect(scrollIntoView).not.toHaveBeenCalled();
        await fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
});
