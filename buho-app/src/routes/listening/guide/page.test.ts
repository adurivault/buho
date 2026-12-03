import { render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './+page.svelte';
import { dayStartMs } from '#lib/visualizations/listeningStory.ts';

const state = vi.hoisted(() => ({ listening: false, sample: false }));

vi.mock('#lib/stores/dataStore.svelte.ts', () => ({
    dataStore: {
        get loaded() {
            return {
                listening: state.listening,
                positions: false,
                messages: false,
                activity: false,
                steps: false,
                health: false,
            };
        },
        get isLoading() {
            return false;
        },
        get isDemo() {
            return state.sample;
        },
        isSample: () => state.sample,
        files: [],
    },
}));

// The charts draw real SVG; this test is about the guide around them. The
// constellation needs a measured width, which jsdom never gives, so it stays out.
vi.mock('#lib/visualizations/d3/listeningCharts.ts', () => ({
    listeningClockChart: () => document.createElement('div'),
}));
vi.mock('#lib/visualizations/d3/yearStrips.ts', () => ({
    yearStripsChart: () => document.createElement('div'),
}));
vi.mock('#lib/visualizations/d3/listeningGuideCharts.ts', () => ({
    playLengthChart: () => document.createElement('div'),
    presenceLanesChart: () => document.createElement('div'),
}));

// The race and the sediment animate on their own; drawn as nothing here.
vi.mock('#lib/components/visualizations/BarChartRace.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/visualizations/guide/DiscoverySediment.svelte', () => ({
    default: () => {},
}));
vi.mock('#lib/data/queries/artistQueries.ts', () => ({
    getTopArtistsMonthly: vi.fn().mockResolvedValue([]),
}));
vi.mock('#lib/data/queries/discoveryQueries.ts', () => ({
    getMonthlyDiscoveryCohorts: vi.fn().mockResolvedValue([]),
}));

vi.mock('#lib/data/queries/behaviorQueries.ts', () => ({
    getAllConnectablePoints: vi.fn(),
    getMacroStats: vi.fn(),
}));
vi.mock('#lib/data/queries/temporalQueries.ts', () => ({
    getHourWeekdayMinutes: vi.fn(),
    getDailyListeningCalendar: vi.fn(),
}));
vi.mock('#lib/data/queries/listeningGuideQueries.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/data/queries/listeningGuideQueries.ts')>()),
    getDayPlays: vi.fn(),
    getListeningSummary: vi.fn(),
    getPlayFlags: vi.fn(),
    getPlayLengthBins: vi.fn(),
    getPlayReasons: vi.fn(),
    getPresenceByMonth: vi.fn(),
    getStoredSpotifyRow: vi.fn(),
}));

import * as behaviorQueries from '#lib/data/queries/behaviorQueries.ts';
import * as temporalQueries from '#lib/data/queries/temporalQueries.ts';
import * as guideQueries from '#lib/data/queries/listeningGuideQueries.ts';

const points = [8, 10, 13, 16, 19, 21, 23].map((hour) => ({
    x: dayStartMs('2023-03-14') + hour * 3_600_000,
    y: hour,
    matched: true,
    metadata: {
        track: 'Low Light',
        artist: 'Marée Basse',
        playedAt: `2023-03-14 ${String(hour).padStart(2, '0')}:00:00`,
        trackUri: null,
    },
}));

const STEP_TITLES = [
    'The export',
    'One play',
    'One day, rebuilt',
    'Every play',
    'Skips',
    'Why plays start and stop',
    'Your devices and your trips',
    'Shuffle, offline, private sessions',
    'Your week and your years',
    'Your artists over time',
    'New music, old music',
    'Totals',
];

function mockExport() {
    vi.mocked(guideQueries.getListeningSummary).mockResolvedValue({
        plays: 1_000,
        firstDate: '2019-01-01',
        lastDate: '2023-03-14',
        days: 640,
        sources: ['spotify'],
    });
    vi.mocked(behaviorQueries.getAllConnectablePoints).mockResolvedValue(points);
    vi.mocked(guideQueries.getPlayLengthBins).mockResolvedValue([
        { bin: 1, plays: 250, minutes: 20 },
        { bin: 40, plays: 750, minutes: 2_480 },
    ]);
    vi.mocked(guideQueries.getPlayReasons).mockResolvedValue({
        start: [
            { reason: 'trackdone', plays: 600 },
            { reason: 'clickrow', plays: 400 },
        ],
        end: [
            { reason: 'trackdone', plays: 700 },
            { reason: 'fwdbtn', plays: 300 },
        ],
    });
    vi.mocked(guideQueries.getPresenceByMonth).mockResolvedValue([
        { kind: 'device', lane: 'Android', month: '2019-01', plays: 900 },
        { kind: 'country', lane: 'FR', month: '2019-01', plays: 880 },
        { kind: 'country', lane: 'JP', month: '2019-01', plays: 20 },
    ]);
    vi.mocked(guideQueries.getPlayFlags).mockResolvedValue({
        shuffle: { known: 1_000, on: 350 },
        offline: { known: 1_000, on: 40 },
        incognito: { known: 1_000, on: 12 },
    });
    vi.mocked(guideQueries.getDayPlays).mockResolvedValue([
        // Two skips stamped with the same second, as fast skipping leaves them.
        {
            playedAt: '2023-03-14 08:00:00',
            endMinute: 480,
            msPlayed: 12_000,
            track: 'Undertow',
            artist: 'Marée Basse',
            reasonEnd: 'fwdbtn',
            source: 'spotify',
        },
        {
            playedAt: '2023-03-14 08:00:00',
            endMinute: 480,
            msPlayed: 700,
            track: 'Riptide',
            artist: 'Marée Basse',
            reasonEnd: 'fwdbtn',
            source: 'spotify',
        },
        {
            playedAt: '2023-03-14 10:00:00',
            endMinute: 600,
            msPlayed: 204_000,
            track: 'Low Light',
            artist: 'Marée Basse',
            reasonEnd: 'trackdone',
            source: 'spotify',
        },
    ]);
    vi.mocked(guideQueries.getStoredSpotifyRow).mockResolvedValue({
        playedAt: '2023-03-14 10:00:00',
        msPlayed: 204_000,
        platform: 'android',
        country: 'FR',
        track: 'Low Light',
        artist: 'Marée Basse',
        album: 'Estran',
        trackUri: 'spotify:track:aaa',
        episodeName: null,
        episodeShowName: null,
        episodeUri: null,
        reasonStart: 'clickrow',
        reasonEnd: 'trackdone',
        shuffle: false,
        skipped: false,
        offline: false,
        incognitoMode: false,
        mediaType: 'track',
    });
    vi.mocked(temporalQueries.getHourWeekdayMinutes).mockResolvedValue([
        { dow: 2, hour: 19, minutes: 900, plays: 300 },
        { dow: 5, hour: 9, minutes: 120, plays: 40 },
    ]);
    vi.mocked(temporalQueries.getDailyListeningCalendar).mockResolvedValue([
        { date: '2023-03-13', value: 40 },
        { date: '2023-03-14', value: 210 },
    ]);
    vi.mocked(behaviorQueries.getMacroStats).mockResolvedValue({
        totalMinutes: 12_345,
        uniqueArtists: 210,
        uniqueTracks: 1_400,
        skipRate: 18,
    });
}

describe('listening guide', () => {
    beforeEach(() => {
        state.listening = false;
        state.sample = false;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe('before any export is loaded', () => {
        it('reads as an article: a title, then every step, with one title each', () => {
            render(Page);

            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'Inside a Spotify streaming history',
                })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
            // The list of steps says exactly what the headings say.
            const contents = screen.getByRole('navigation', { name: 'Steps of this guide' });
            expect(
                within(contents)
                    .getAllByRole('link')
                    .map((link) => link.textContent?.replace(/^\d+\s*/, ''))
            ).toEqual(STEP_TITLES);
        });

        it('starts from the zip Spotify sends, folded', () => {
            render(Page);
            const files = screen.getByRole('group', { name: 'The export, folded' });
            expect(files).toHaveTextContent('my_spotify_data.zip');
            expect(files).toHaveTextContent('Streaming_History_Audio_2016-2019_0.json');
            expect(files).toHaveTextContent('In each file, one row per play');
        });

        it('shows an example row, a note beside each line, the address masked', () => {
            const { container } = render(Page);
            const record = screen.getByRole('group', { name: 'An example play' });

            for (const field of ['"ts"', '"ms_played"', '"reason_end"', '"incognito_mode"']) {
                expect(record).toHaveTextContent(field);
            }
            expect(record).toHaveTextContent('When the play ended, in UTC');
            expect(record).toHaveTextContent('Played for 3:32');
            expect(container).not.toHaveTextContent('203.0.113.24');
        });

        it('offers the way in, and claims nothing about an export it has not seen', () => {
            render(Page);

            expect(screen.getByText('Drop your export to draw them')).toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'Use the sample instead' })
            ).toBeInTheDocument();
            expect(screen.queryByText('In your export')).not.toBeInTheDocument();
            expect(guideQueries.getListeningSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.listening = true;
            mockExport();
        });

        it('opens a day, and the row of its longest play', async () => {
            render(Page);

            expect(
                await screen.findByRole('slider', { name: /Every play of/ })
            ).toBeInTheDocument();
            const record = await screen.findByRole('group', {
                name: 'The play you picked, as the export records it',
            });
            expect(guideQueries.getDayPlays).toHaveBeenCalledWith('2023-03-14');
            expect(guideQueries.getStoredSpotifyRow).toHaveBeenCalledWith('2023-03-14 10:00:00');
            expect(record).toHaveTextContent('"ms_played": 204000');
            expect(record).toHaveTextContent('Started: you picked it from a list');
            // The import keeps neither of these as the file wrote them.
            expect(record).not.toHaveTextContent('"skipped"');
        });

        it("puts the export's own figures in the notes", async () => {
            render(Page);

            await waitFor(() => {
                expect(screen.getAllByText('In your export').length).toBeGreaterThan(3);
            });
            const notes = screen
                .getAllByText('In your export')
                .map((label) => (label.parentElement?.textContent ?? '').replace(/\s+/g, ' '));
            expect(notes.some((note) => note.includes('ended before 30'))).toBe(true);
            expect(notes.some((note) => note.includes('track before had finished'))).toBe(true);
            expect(notes.some((note) => /2\s*skipped/.test(note))).toBe(true);
        });

        it('counts the three flags', async () => {
            render(Page);

            expect(await screen.findByText('plays in a private session')).toBeInTheDocument();
            const tiles = screen.getByLabelText('The three flags, in your export');
            expect(within(tiles).getByText((12).toLocaleString())).toBeInTheDocument();
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            render(Page);

            await waitFor(() => {
                expect(screen.getAllByText('In the sample').length).toBeGreaterThan(0);
            });
            expect(screen.queryByText('In your export')).not.toBeInTheDocument();
        });

        it('ends on the Explorer and the Others page', () => {
            render(Page);
            expect(screen.getByRole('link', { name: 'Open the Explorer' })).toHaveAttribute(
                'href',
                '/listening/explore'
            );
            expect(screen.getByRole('link', { name: 'See Others' })).toHaveAttribute(
                'href',
                '/listening/others'
            );
        });
    });
});
