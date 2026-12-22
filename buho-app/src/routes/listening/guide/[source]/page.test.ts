import { render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Guide from './ListeningGuide.svelte';
import { dayStartMs } from '#lib/visualizations/listeningStory.ts';
import type { PlaySource } from '#lib/types/play.ts';

/** The guide of one service, Spotify's unless told otherwise. */
const renderGuide = (source: PlaySource = 'spotify') => render(Guide, { props: { source } });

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
import * as artistQueries from '#lib/data/queries/artistQueries.ts';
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
    getStoredPlay: vi.fn().mockResolvedValue(null),
    getTopTracks: vi.fn().mockResolvedValue([]),
    getPlaysBySource: vi.fn().mockResolvedValue([]),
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

const STEP_TITLES = ['One row per play', 'Where and when', 'Every year at once'];

const fold = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');
/** The prose of a part, all its paragraphs as one line. */
const prose = (id: string) =>
    fold(
        [...(document.getElementById(id)?.querySelectorAll('.guide-prose') ?? [])]
            .map((block) => block.textContent)
            .join(' ')
    );

function mockExport() {
    vi.mocked(guideQueries.getListeningSummary).mockResolvedValue({
        plays: 1_000,
        firstDate: '2019-01-01',
        lastDate: '2023-03-14',
        days: 640,
        unknownLength: 0,
        isrcs: 0,
        tracks: 1_400,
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
        { date: '2019-03-14', value: 5 },
        { date: '2023-03-13', value: 40 },
        { date: '2023-03-14', value: 210 },
    ]);
    vi.mocked(behaviorQueries.getMacroStats).mockResolvedValue({
        totalMinutes: 12_345,
        uniqueArtists: 210,
        uniqueTracks: 1_400,
        skipRate: 18,
    });
    vi.mocked(artistQueries.getTopArtistsMonthly).mockResolvedValue([
        { month: '2023-02', artist: 'Marée Basse', value: 300 },
        { month: '2023-03', artist: 'Marée Basse', value: 200 },
        { month: '2023-03', artist: 'Les Brisants', value: 450 },
    ]);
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
        it('reads as an article: a title, then a few parts, with one title each', () => {
            renderGuide();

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

        it('says what the export is, and how it differs from the basic data', () => {
            renderGuide();
            expect(prose('listening-row')).toContain('a zip of JSON files, a few years each');
            expect(prose('listening-row')).toContain('only covers the last year');
            expect(prose('listening-row')).toContain('This one is invented.');
        });

        it('shows an example row, a note beside each line, the address masked', () => {
            const { container } = renderGuide();
            const record = screen.getByRole('group', { name: 'An example play' });

            for (const field of ['"ts"', '"ms_played"', '"reason_end"', '"incognito_mode"']) {
                expect(record).toHaveTextContent(field);
            }
            expect(record).toHaveTextContent('When the play ended, in UTC');
            expect(record).toHaveTextContent('Played for 3:32');
            expect(container).not.toHaveTextContent('203.0.113.24');
        });

        it('offers the sample in its figures, and claims nothing about an export it has not seen', () => {
            renderGuide();

            expect(
                screen.getAllByRole('button', { name: 'Draw it with the sample' }).length
            ).toBeGreaterThan(0);
            expect(document.querySelectorAll('.guide-value:not(.placeholder)')).toHaveLength(0);
            expect(document.querySelectorAll('.guide-value.placeholder').length).toBeGreaterThan(0);
            expect(guideQueries.getListeningSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            state.listening = true;
            mockExport();
        });

        it('opens a day, and the row of its longest play', async () => {
            renderGuide();

            expect(
                await screen.findByRole('slider', { name: /Every play of/ })
            ).toBeInTheDocument();
            const record = await screen.findByRole('group', {
                name: 'The play you picked, as the export records it',
            });
            expect(guideQueries.getDayPlays).toHaveBeenCalledWith('spotify', '2023-03-14');
            expect(guideQueries.getListeningSummary).toHaveBeenCalledWith('spotify', undefined);
            expect(guideQueries.getStoredSpotifyRow).toHaveBeenCalledWith('2023-03-14 10:00:00');
            expect(record).toHaveTextContent('"ms_played": 204000');
            expect(record).toHaveTextContent('Started: you picked it from a list');
            // The import keeps neither of these as the file wrote them.
            expect(record).not.toHaveTextContent('"skipped"');
        });

        it("puts the export's own figures inside the sentences, in colour", async () => {
            renderGuide();

            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /covers \d+ plays \(.+ of listening\) over 3 days, between/
                )
            );
            expect(prose('listening-row')).toContain(
                fold(`one row per play: ${(1_000).toLocaleString()} here.`)
            );
            expect(prose('listening-row')).toContain(
                'This one is the play picked in the day further down.'
            );
            expect(prose('listening-row')).toContain('25% of the plays here, 250 in all.');
            expect(prose('listening-row')).toContain(
                '60% of the plays here started because the track before had finished.'
            );
            expect(prose('listening-row')).toContain(
                'three yes-or-no fields, shuffle, offline and incognito_mode: 35% of the plays here were on shuffle, 40 offline and 12 in a private session.'
            );
            expect(prose('listening-when')).toContain(
                '1 kind of device here, 2 countries, mostly France.'
            );
            await waitFor(() =>
                expect(prose('listening-when')).toContain('3 plays on the day shown.')
            );
            expect(prose('listening-when')).toContain(
                'gives a week: you listen most on Tuesdays around 19:00.'
            );
            await waitFor(() =>
                expect(prose('listening-years')).toContain(
                    'Over the whole history, Marée Basse comes first'
                )
            );
            expect(prose('listening-years')).toContain(
                fold(`${(1_400).toLocaleString()} different tracks here, by 210 artists.`)
            );
            expect(prose('listening-years')).toContain('The export covers all of them: 5 here.');
        });

        it('says when the figures come from the sample', async () => {
            state.sample = true;
            renderGuide();

            await waitFor(() =>
                expect(fold(document.querySelector('.period .live')?.textContent)).toMatch(
                    /It reads the sample, an invented history\./
                )
            );
        });

        it('ends on the Explorer and the Others page', () => {
            renderGuide();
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

describe('the guides by service', () => {
    beforeEach(() => {
        state.listening = false;
        state.sample = false;
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('offers one guide per service, the one on screen marked', () => {
        renderGuide('deezer');
        const picker = screen.getByRole('navigation', { name: 'Guides by service' });
        expect(
            within(picker)
                .getAllByRole('link')
                .map((link) => [link.textContent?.trim(), link.getAttribute('href')])
        ).toEqual([
            ['Spotify', '/listening/guide/spotify'],
            ['Deezer', '/listening/guide/deezer'],
            ['Last.fm', '/listening/guide/lastfm'],
        ]);
        expect(within(picker).getByRole('link', { current: 'page' })).toHaveTextContent('Deezer');
    });

    describe('Deezer, before any export', () => {
        it('reads as its own article, with nothing on fields Deezer does not keep', () => {
            renderGuide('deezer');
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Deezer listening history' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(['One row per play', 'Where and when', 'Every year at once']);
            expect(prose('listening-row')).not.toContain('reason_end');
            expect(prose('listening-when')).toContain('There is no country, only the IP address.');
        });

        it('shows a row of the sheet, column by column, the address masked', () => {
            const { container } = renderGuide('deezer');
            const row = screen.getByRole('group', { name: 'An example play' });
            expect(row).toHaveTextContent('10_listeningHistory');
            expect(row).toHaveTextContent(/Listening Time\s+= 212/);
            expect(row).toHaveTextContent('The recording’s code, the same on every service');
            expect(row.textContent).not.toMatch(/[{}"]/);
            expect(container).not.toHaveTextContent('203.0.113.24');
        });

        it('says the history has holes, and offers no sample of another service', () => {
            renderGuide('deezer');
            expect(prose('listening-years')).toContain('Deezer’s history is partial');
            expect(screen.queryByRole('button', { name: 'Draw it with the sample' })).toBeNull();
        });
    });

    describe('Deezer, with an export', () => {
        beforeEach(() => {
            state.listening = true;
            mockExport();
            vi.mocked(guideQueries.getListeningSummary).mockResolvedValue({
                plays: 1_000,
                firstDate: '2015-01-01',
                lastDate: '2019-03-14',
                days: 300,
                unknownLength: 40,
                isrcs: 850,
                tracks: 900,
            });
            vi.mocked(temporalQueries.getDailyListeningCalendar).mockResolvedValue([
                { date: '2015-03-13', value: 40 },
                { date: '2019-03-14', value: 210 },
            ]);
            vi.mocked(guideQueries.getStoredPlay).mockResolvedValue({
                playedAt: '2023-03-14 10:00:00',
                track: 'Low Light',
                artist: 'Marée Basse',
                album: 'Estran',
                isrc: 'ZZ0A12300001',
                ipAddr: '203.0.113.9',
                msPlayed: 204_000,
                platform: 'android',
            });
        });

        it('reads Deezer’s plays, and fits the sentences to them', async () => {
            renderGuide('deezer');
            await waitFor(() =>
                expect(prose('listening-row')).toContain('850 different recordings here.')
            );
            expect(guideQueries.getListeningSummary).toHaveBeenCalledWith('deezer', undefined);
            expect(guideQueries.getPlayLengthBins).toHaveBeenCalledWith('deezer', undefined);
            expect(prose('listening-row')).toContain(
                '25% of the plays here last under 30 seconds.'
            );
            expect(prose('listening-row')).toContain('For 40 plays, Deezer wrote −1');
            expect(prose('listening-when')).toContain('1 kind of device here.');
            // 2015 to 2019, music in two of the five years.
            expect(prose('listening-years')).toContain('3 of the 5 years here have no play.');
        });

        it('shows the row of the play picked on its day', async () => {
            renderGuide('deezer');
            const row = await screen.findByRole('group', {
                name: 'The play you picked, as the sheet records it',
            });
            expect(guideQueries.getStoredPlay).toHaveBeenCalledWith(
                'deezer',
                '2023-03-14 10:00:00'
            );
            expect(row).toHaveTextContent(/Listening Time\s+= 204/);
            expect(row).not.toHaveTextContent('203.0.113.9');
            expect(prose('listening-row')).toContain(
                'This one is the play picked in the day further down.'
            );
        });
    });

    describe('Last.fm', () => {
        it('reads as its own article, counting scrobbles', () => {
            renderGuide('lastfm');
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Last.fm scrobbles export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(['One scrobble per track', 'Days and hours', 'Every year at once']);
            expect(prose('listening-row')).toContain('half its length or four minutes');
            // No duration on a scrobble: no time of listening to hold a place for.
            expect(fold(document.querySelector('.lede')?.textContent)).not.toContain(
                'of listening'
            );
        });

        it('shows a scrobble as the exporter writes it, the cover links folded', () => {
            renderGuide('lastfm');
            const scrobble = screen.getByRole('group', { name: 'An example scrobble' });
            expect(scrobble).toHaveTextContent('"uts":');
            expect(scrobble).toHaveTextContent('"image": [ … ]');
            expect(scrobble).toHaveTextContent('When it started, in seconds since 1970');
        });

        it('names the track scrobbled most, and counts plays rather than minutes', async () => {
            state.listening = true;
            mockExport();
            vi.mocked(guideQueries.getTopTracks).mockResolvedValue([
                { track: 'Shoreline', artist: 'Paper Coast', plays: 120 },
                { track: 'Kite', artist: null, plays: 60 },
            ]);
            renderGuide('lastfm');
            await waitFor(() =>
                expect(prose('listening-row')).toContain(
                    'The track scrobbled most is Shoreline, by Paper Coast, 120 times.'
                )
            );
            expect(guideQueries.getTopTracks).toHaveBeenCalledWith('lastfm', 8, undefined);
            expect(temporalQueries.getDailyListeningCalendar).toHaveBeenCalledWith(
                'plays',
                undefined,
                'lastfm'
            );
            expect(screen.queryByRole('group', { name: 'Count' })).toBeNull();
        });
    });
});
