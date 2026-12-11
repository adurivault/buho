import { render, screen, waitFor, within } from '@testing-library/svelte';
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
    getDayPhotos: vi.fn(),
    getStoredPhotoRow: vi.fn(),
    getOriginsByMonth: vi.fn(),
    getCamerasByMonth: vi.fn(),
    getBursts: vi.fn(),
    getOpened: vi.fn(),
    getScoreSample: vi.fn(),
    getScoresPresent: vi.fn(),
}));

import * as queries from '#lib/data/queries/photosGuideQueries.ts';

const STEP_TITLES = [
    'The library',
    'One photo, one row',
    'One day, rebuilt',
    'Every day, year by year',
    'The apps that added them',
    'The cameras that took them',
    'The frames Photos keeps out of sight',
    'The ones you open',
    'How Photos ranks them',
];

beforeEach(() => {
    state.loaded = false;
    vi.mocked(queries.getPhotoGuideSummary).mockResolvedValue({
        photos: 4,
        videos: 1,
        faces: 2,
        days: 2,
        firstDate: '2024-01-05',
        lastDate: '2024-03-02',
        scored: 2,
        withoutCamera: 1,
    });
    vi.mocked(queries.getPhotoDays).mockResolvedValue([
        { date: '2024-01-05', items: 4, spanMinutes: 600 },
        { date: '2024-03-02', items: 1, spanMinutes: 0 },
    ]);
    vi.mocked(queries.getDayPhotos).mockResolvedValue([
        {
            uuid: 'S',
            time: '08:00:00',
            minute: 480,
            kind: 'photo',
            subtype: 'screenshot',
            durationSeconds: null,
            burstFrames: null,
            origin: 'Screenshot',
            filename: null,
        },
        {
            uuid: 'A',
            time: '09:30:00',
            minute: 570,
            kind: 'photo',
            subtype: null,
            durationSeconds: null,
            burstFrames: null,
            origin: 'Camera',
            filename: 'IMG_0001.HEIC',
        },
        {
            uuid: 'V',
            time: '18:00:00',
            minute: 1080,
            kind: 'video',
            subtype: null,
            durationSeconds: 20,
            burstFrames: null,
            origin: 'Camera',
            filename: 'IMG_0002.MOV',
        },
    ]);
    vi.mocked(queries.getStoredPhotoRow).mockImplementation(async (uuid) => ({
        ...EXAMPLE_PHOTO,
        uuid: `${uuid}0000000-0000-4000-8000-000000000000`,
    }));
    vi.mocked(queries.getOriginsByMonth).mockResolvedValue([
        { month: '2024-01', origin: 'Camera', items: 3 },
        { month: '2024-01', origin: 'Screenshot', items: 1 },
        { month: '2024-03', origin: 'Camera', items: 1 },
    ]);
    vi.mocked(queries.getCamerasByMonth).mockResolvedValue([
        { camera: 'Phone One', month: '2024-01', items: 3 },
    ]);
    vi.mocked(queries.getBursts).mockResolvedValue([
        { uuid: 'B', date: '2024-03-02', time: '10:00', frames: 7 },
    ]);
    vi.mocked(queries.getOpened).mockResolvedValue({
        counted: 4,
        never: 1,
        opens: 20,
        top: [{ uuid: 'A', date: '2024-01-05', kind: 'photo', views: 12 }],
    });
    vi.mocked(queries.getScoresPresent).mockResolvedValue(['overall', 'failure']);
    vi.mocked(queries.getScoreSample).mockResolvedValue([
        { uuid: 'A', date: '2024-01-05', year: 2024, scores: { overall: 0.8, failure: -0.2 } },
        { uuid: 'B', date: '2024-03-02', year: 2024, scores: { overall: 0.3 } },
    ]);
});

describe('Photos guide, before a library is dropped', () => {
    it('explains the library step by step, in words a search can read', () => {
        render(Page);
        expect(
            screen.getByRole('heading', { level: 1, name: 'Inside an Apple Photos library' })
        ).toBeInTheDocument();
        for (const title of STEP_TITLES) {
            expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
        }
        expect(screen.getAllByText(/1 January 2001/).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/−180/).length).toBeGreaterThan(0);
    });

    it('shows the invented photo in the row, and the way in', () => {
        render(Page);
        const row = screen.getByRole('group', { name: 'An example photo' });
        expect(within(row).getByText(`'${EXAMPLE_PHOTO.uuid}'`)).toBeInTheDocument();
        expect(screen.getByText('Drop your Photos Library to draw them')).toBeInTheDocument();
        expect(screen.getByText(/Nothing to request/)).toBeInTheDocument();
        expect(screen.queryByText('In your library')).not.toBeInTheDocument();
        expect(queries.getPhotoGuideSummary).not.toHaveBeenCalled();
    });

    it('leaves the faces to their own page', () => {
        render(Page);
        expect(screen.queryByText(/guesses about the people/i)).not.toBeInTheDocument();
    });
});

describe('Photos guide, with a library', () => {
    beforeEach(() => {
        state.loaded = true;
    });

    it('says what the library holds, apart from the prose', async () => {
        render(Page);
        await waitFor(() => expect(screen.getByText('4 photos')).toBeInTheDocument());
        // The hero's note: the whole library, with its first and last day.
        const hero = screen.getByText('4 photos').closest('aside')!;
        expect(within(hero).getByText('1 video')).toBeInTheDocument();
        expect(within(hero).getByText('In your library')).toBeInTheDocument();
        // Only the database was dropped: no previews.
        expect(screen.getByText(/Only the database was dropped/)).toBeInTheDocument();
    });

    it('opens on a day and shows its first photo that is not a screenshot in the row', async () => {
        render(Page);
        await waitFor(() =>
            expect(
                screen.getByRole('group', {
                    name: 'The photo you picked, as the library stores it',
                })
            ).toBeInTheDocument()
        );
        expect(queries.getDayPhotos).toHaveBeenCalledWith('2024-01-05');
        expect(queries.getStoredPhotoRow).toHaveBeenCalledWith('A');
        const sheet = screen.getByRole('list', { name: /The day's pictures/ });
        expect(within(sheet).getByRole('button', { name: '09:30, photo' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        expect(screen.getByText(/1 screenshot among them/)).toBeInTheDocument();
    });

    it('counts the bursts and offers the scores the library carries', async () => {
        render(Page);
        await waitFor(() => expect(screen.getByText('frames out of sight')).toBeInTheDocument());
        expect(screen.getByText('6')).toBeInTheDocument();
        const orders = screen.getByRole('group', { name: 'Rank the photos by' });
        expect(within(orders).getByRole('button', { name: 'Overall' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        expect(within(orders).getByRole('button', { name: /Failure/ })).toBeInTheDocument();
        expect(within(orders).queryByRole('button', { name: 'Curation' })).toBeNull();
        expect(screen.getByRole('link', { name: 'Open the Explorer' })).toBeInTheDocument();
    });
});
