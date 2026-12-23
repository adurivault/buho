import { render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    coverage,
    figures,
    fold,
    loadRows,
    placeholders,
    prose,
    useGuidePage,
} from '#lib/guide/page.testutil.ts';
import AppleMusicGuide from './AppleMusicGuide.svelte';
import DeezerGuide from './DeezerGuide.svelte';
import LastfmGuide from './LastfmGuide.svelte';
import SpotifyGuide from './SpotifyGuide.svelte';

// The charts draw real SVG; this test is about the guide around them. The
// constellation needs a measured width, which jsdom never gives, so it stays out.
vi.mock('#lib/visualizations/d3/weekHour.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/visualizations/d3/weekHour.ts')>()),
    weekHourChart: () => document.createElement('div'),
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
vi.mock('#lib/data/queries/listeningGuideQueries.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/data/queries/listeningGuideQueries.ts')>()),
    getArtistMonths: vi.fn().mockResolvedValue([]),
    getDiscoveryCohorts: vi.fn().mockResolvedValue([]),
    getPlayPoints: vi.fn(),
    getListeningWeek: vi.fn(),
    getListeningDays: vi.fn(),
    getDayPlays: vi.fn(),
    getListeningSummary: vi.fn(),
    getPlayFlags: vi.fn(),
    getPlayLengthBins: vi.fn(),
    getPlayReasons: vi.fn(),
    getPresenceByMonth: vi.fn(),
    getStoredSpotifyRow: vi.fn(),
    getStoredPlay: vi.fn().mockResolvedValue(null),
    getTopTracks: vi.fn().mockResolvedValue([]),
}));

import * as guideQueries from '#lib/data/queries/listeningGuideQueries.ts';

const points = [8, 10, 13, 16, 19, 21, 23].map((hour) => ({
    x: Date.UTC(2023, 2, 14),
    y: hour,
    at: `2023-03-14 ${String(hour).padStart(2, '0')}:00:00`,
    matched: true,
    track: 'Low Light',
    artist: 'Marée Basse',
}));

const STEP_TITLES = ['One row per play', 'Where and when', 'Every year at once'];

function mockExport() {
    vi.mocked(guideQueries.getListeningSummary).mockResolvedValue({
        plays: 1_000,
        minutes: 12_345,
        tracks: 1_400,
        artists: 210,
        unknownLength: 0,
        isrcs: 0,
    });
    vi.mocked(guideQueries.getPlayPoints).mockResolvedValue(points);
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
    vi.mocked(guideQueries.getListeningWeek).mockResolvedValue([
        { dow: 2, hour: 19, value: 900 },
        { dow: 5, hour: 9, value: 120 },
    ]);
    vi.mocked(guideQueries.getListeningDays).mockResolvedValue([
        { date: '2019-03-14', value: 5 },
        { date: '2023-03-13', value: 40 },
        { date: '2023-03-14', value: 210 },
    ]);
    vi.mocked(guideQueries.getArtistMonths).mockResolvedValue([
        { month: '2023-02', name: 'Marée Basse', value: 300 },
        { month: '2023-03', name: 'Marée Basse', value: 200 },
        { month: '2023-03', name: 'Les Brisants', value: 450 },
    ]);
}

useGuidePage();

describe('listening guide', () => {
    describe('before any export is loaded', () => {
        it('reads as an article: a title, then a few parts, with one title each', () => {
            render(SpotifyGuide);

            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'Inside a Spotify streaming history',
                })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(STEP_TITLES);
        });

        it('shows an example row, a note beside each line, the address masked', () => {
            const { container } = render(SpotifyGuide);
            const record = screen.getByRole('group', { name: 'An example play' });

            for (const field of ['"ts"', '"ms_played"', '"reason_end"', '"incognito_mode"']) {
                expect(record).toHaveTextContent(field);
            }
            expect(record).toHaveTextContent('When the play ended, in UTC');
            expect(record).toHaveTextContent('Played for 3:32');
            expect(container).not.toHaveTextContent('203.0.113.24');
        });

        it('offers the sample in its figures, and claims nothing about an export it has not seen', () => {
            render(SpotifyGuide);

            expect(
                screen.getAllByRole('button', { name: 'Draw it with the sample' }).length
            ).toBeGreaterThan(0);
            expect(figures()).toHaveLength(0);
            expect(placeholders().length).toBeGreaterThan(0);
            expect(guideQueries.getListeningSummary).not.toHaveBeenCalled();
        });
    });

    describe('with an export', () => {
        beforeEach(() => {
            loadRows('listening', { spotify: 1_000 });
            mockExport();
        });

        it('opens a day, and the row of its longest play', async () => {
            render(SpotifyGuide);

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
            render(SpotifyGuide);

            await waitFor(() =>
                expect(coverage()).toMatch(
                    /covers \d+ plays \(.+ of listening\) over 3 days, between/
                )
            );
            expect(prose('listening-row')).toContain(fold(`${(1_000).toLocaleString()} here.`));
            await waitFor(() =>
                expect(prose('listening-row')).toContain(
                    'This one is the play picked in the day further down.'
                )
            );
            expect(prose('listening-row')).toContain('25% of the plays here, 250 in all.');
            expect(prose('listening-row')).toContain('60% of the plays here started');
            expect(prose('listening-row')).toContain(
                '35% of the plays here were on shuffle, 40 offline and 12 in a private session'
            );
            expect(prose('listening-when')).toContain(
                '1 kind of device here, 2 countries, mostly France'
            );
            await waitFor(() =>
                expect(prose('listening-when')).toContain('3 plays on the day shown.')
            );
            expect(prose('listening-when')).toContain('on Tuesdays around 19:00');
            await waitFor(() =>
                expect(prose('listening-years')).toContain('Marée Basse comes first')
            );
            expect(prose('listening-years')).toContain(
                fold(`${(1_400).toLocaleString()} different tracks here, by 210 artists.`)
            );
            expect(prose('listening-years')).toContain('5 here.');
        });

        it('ends on the Explorer and the page of more charts', () => {
            render(SpotifyGuide);
            expect(screen.getByRole('link', { name: 'Open the Explorer' })).toHaveAttribute(
                'href',
                '/listening/explore'
            );
            expect(screen.getByRole('link', { name: 'More charts' })).toHaveAttribute(
                'href',
                '/listening/others'
            );
        });
    });
});

describe('the guides by service', () => {
    describe('Deezer, before any export', () => {
        it('reads as its own article, with nothing on fields Deezer does not keep', () => {
            render(DeezerGuide);
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Deezer listening history' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(['One row per play', 'Where and when', 'Every year at once']);
            expect(prose('listening-row')).not.toContain('reason_end');
        });

        it('shows a row of the sheet, column by column, the address masked', () => {
            const { container } = render(DeezerGuide);
            const row = screen.getByRole('group', { name: 'An example play' });
            expect(row).toHaveTextContent('10_listeningHistory');
            expect(row).toHaveTextContent(/Listening Time\s+= 212/);
            expect(row).toHaveTextContent('The recording’s code, the same on every service');
            expect(row.textContent).not.toMatch(/[{}"]/);
            expect(container).not.toHaveTextContent('203.0.113.24');
        });

        it('offers no sample of another service', () => {
            render(DeezerGuide);
            expect(screen.queryByRole('button', { name: 'Draw it with the sample' })).toBeNull();
        });
    });

    describe('Deezer, with an export', () => {
        beforeEach(() => {
            loadRows('listening', { deezer: 1_000 });
            mockExport();
            vi.mocked(guideQueries.getListeningSummary).mockResolvedValue({
                plays: 1_000,
                minutes: 2_500,
                tracks: 900,
                artists: 80,
                unknownLength: 40,
                isrcs: 850,
            });
            vi.mocked(guideQueries.getListeningDays).mockResolvedValue([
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
                country: null,
                reasonEnd: null,
            });
        });

        it('reads Deezer’s plays, and fits the sentences to them', async () => {
            render(DeezerGuide);
            await waitFor(() =>
                expect(prose('listening-row')).toContain('850 different recordings here.')
            );
            expect(guideQueries.getListeningSummary).toHaveBeenCalledWith('deezer', undefined);
            expect(guideQueries.getPlayLengthBins).toHaveBeenCalledWith('deezer', undefined);
            expect(prose('listening-row')).toContain('25% of the plays here last under 30 seconds');
            expect(prose('listening-row')).toContain('For 40 plays, Deezer wrote −1');
            expect(prose('listening-when')).toContain('1 kind of device here.');
            // 2015 to 2019, music in two of the five years.
            expect(prose('listening-years')).toContain('3 of the 5 years here have no play.');
        });

        it('shows the row of the play picked on its day', async () => {
            render(DeezerGuide);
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

    describe('Apple Music', () => {
        it('reads as its own article, and says that the file names no artist', () => {
            render(AppleMusicGuide);
            expect(
                screen.getByRole('heading', {
                    level: 1,
                    name: 'Inside an Apple Music play history',
                })
            ).toBeInTheDocument();
            const row = screen.getByRole('group', { name: 'An example play' });
            expect(row).toHaveTextContent(/End Reason Type\s+= NATURAL_END_OF_TRACK/);
            expect(row).not.toHaveTextContent('Hollow Pines');
            expect(row).not.toHaveTextContent('203.0.113.24');
            expect(figures()).toHaveLength(0);
        });

        it('says why its plays stopped, in Apple’s words', async () => {
            loadRows('listening', { 'apple-music': 1_000 });
            mockExport();
            vi.mocked(guideQueries.getListeningDays).mockResolvedValue([
                { date: '2016-03-13', value: 40 },
                { date: '2019-03-14', value: 210 },
            ]);
            vi.mocked(guideQueries.getStoredPlay).mockResolvedValue(null);
            render(AppleMusicGuide);
            const reasons = await screen.findByRole('list', { name: 'Why the plays stopped' });
            expect(reasons).toHaveTextContent('NATURAL_END_OF_TRACK');
            expect(reasons).toHaveTextContent('TRACK_SKIPPED_FORWARDS');
            expect(guideQueries.getPlayReasons).toHaveBeenCalledWith('apple-music', undefined);
            expect(prose('listening-row')).toContain(
                '35% of the plays here, and offline, 40 plays'
            );
            expect(prose('listening-years')).toContain('There are 4 years here.');
        });
    });

    describe('Last.fm', () => {
        it('reads as its own article, counting scrobbles', () => {
            render(LastfmGuide);
            expect(
                screen.getByRole('heading', { level: 1, name: 'Inside a Last.fm scrobbles export' })
            ).toBeInTheDocument();
            expect(
                screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
            ).toEqual(['One scrobble per track', 'Days and hours', 'Every year at once']);
            // No duration on a scrobble: no time of listening to hold a place for.
            expect(fold(document.querySelector('.lede')?.textContent)).not.toContain(
                'of listening'
            );
        });

        it('shows a scrobble as the exporter writes it, the cover links folded', () => {
            render(LastfmGuide);
            const scrobble = screen.getByRole('group', { name: 'An example scrobble' });
            expect(scrobble).toHaveTextContent('"uts":');
            expect(scrobble).toHaveTextContent('"image": [ … ]');
            expect(scrobble).toHaveTextContent('When it started, in seconds since 1970');
        });

        it('names the track scrobbled most, and counts plays rather than minutes', async () => {
            loadRows('listening', { lastfm: 1_000 });
            mockExport();
            vi.mocked(guideQueries.getListeningSummary).mockResolvedValue({
                plays: 1_000,
                minutes: null,
                tracks: 900,
                artists: 80,
                unknownLength: 1_000,
                isrcs: 0,
            });
            vi.mocked(guideQueries.getTopTracks).mockResolvedValue([
                { track: 'Shoreline', artist: 'Paper Coast', plays: 120 },
                { track: 'Kite', artist: null, plays: 60 },
            ]);
            render(LastfmGuide);
            await waitFor(() =>
                expect(prose('listening-row')).toContain('Shoreline, by Paper Coast, 120 times')
            );
            expect(guideQueries.getTopTracks).toHaveBeenCalledWith('lastfm', 8, undefined);
            expect(guideQueries.getListeningDays).toHaveBeenCalledWith('lastfm', 'plays');
            expect(screen.queryByRole('group', { name: 'Count' })).toBeNull();
        });
    });
});
