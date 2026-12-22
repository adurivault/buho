// The free-axis scatters' figures against the real DuckDB engine, over a history
// two services wrote: what one records and the other does not is the hard part.
import { describe, it, expect, beforeAll } from 'vitest';
import { storeColumns, useHeadlessEngine } from '../db/headless.testutil';
import { PLAYS_TABLE } from '../db';
import {
    getArtistAnalysis,
    getDayAnalysis,
    getTrackAnalysis,
    getTrackMonths,
} from './listeningAnalysisQueries';

useHeadlessEngine();

const play = (timestamp: string, track: string, extra: Record<string, unknown> = {}) => ({
    source: 'spotify',
    timestamp,
    date: timestamp.slice(0, 10),
    artist_name: 'Paper Coast',
    track_name: track,
    ms_played: 60_000,
    shuffle: false,
    skipped: false,
    reason_start: 'trackdone',
    reason_end: 'trackdone',
    ...extra,
});
/** What Deezer's spreadsheet records of a play: when, what, and how long. */
const deezer = {
    source: 'deezer',
    shuffle: null,
    skipped: null,
    reason_start: null,
    reason_end: null,
};

beforeAll(async () => {
    await storeColumns(PLAYS_TABLE, [
        // A Friday: one track picked and cut short, twice more on shuffle, one Deezer play.
        play('2024-03-01 20:00:00', 'Shoreline', {
            reason_start: 'clickrow',
            reason_end: 'fwdbtn',
            skipped: true,
        }),
        play('2024-03-01 21:00:00', 'Shoreline', { shuffle: true }),
        play('2024-03-01 22:00:00', 'SHORELINE', { shuffle: true }),
        play('2024-03-01 09:00:00', 'Driftwood', { ...deezer, ms_played: 180_000 }),
        // Ten days later, Deezer alone.
        play('2024-03-11 09:00:00', 'Driftwood', deezer),
        // Another artist, with enough plays to be placed.
        ...Array.from({ length: 20 }, (_, i) =>
            play(`2024-04-0${1 + (i % 2)} 10:${10 + i}:00`, i < 15 ? 'Kite' : 'Lantern', {
                artist_name: 'Hollow Pines',
            })
        ),
        // A scrobble has no duration, a podcast no artist.
        play('2024-04-02 12:00:00', 'Kite', {
            ...deezer,
            source: 'lastfm',
            artist_name: 'Hollow Pines',
            ms_played: null,
        }),
        play('2024-04-02 13:00:00', 'Episode 1', { artist_name: null }),
    ]);
});

describe('getArtistAnalysis', () => {
    it('places the artists played often enough', async () => {
        expect(await getArtistAnalysis()).toEqual([
            {
                artist: 'Hollow Pines',
                totalMinutes: 20,
                playCount: 20,
                uniqueTracks: 2,
                activeDays: 2,
                intentionalStopRate: 0,
                intentionalStartRate: 0,
                shuffleRate: 0,
                skipRate: 0,
                eveningRate: 0,
                meanListenDateEpochMs: expect.closeTo(Date.UTC(2024, 3, 1, 22, 19, 30), -3),
                listenDateVarianceDays2: expect.closeTo(0.25, 2),
                recencyDays: 0,
                repeatIntensity: 10,
            },
        ]);
    });
});

describe('getTrackAnalysis', () => {
    it('counts a track under one title, however it is cased', async () => {
        const tracks = await getTrackAnalysis();
        expect(tracks.map(({ track, playCount }) => [track.toLowerCase(), playCount])).toEqual([
            ['kite', 15],
            ['lantern', 5],
            ['shoreline', 3],
            ['driftwood', 2],
        ]);
        expect(tracks[2]).toMatchObject({
            artist: 'Paper Coast',
            totalMinutes: 3,
            activeDays: 1,
            intentionalityRate: 33.3,
            skipRate: 33.3,
            maxSameDayPlays: 3,
            artistPrevalenceRate: 60,
        });
    });

    it('has no rate for a track whose service records none', async () => {
        const driftwood = (await getTrackAnalysis()).find((row) => row.track === 'Driftwood');
        expect(driftwood).toMatchObject({
            playCount: 2,
            intentionalityRate: null,
            skipRate: null,
            maxSameDayPlays: 1,
        });
    });
});

describe('getDayAnalysis', () => {
    it('takes each rate over the plays that recorded it', async () => {
        const days = await getDayAnalysis();
        expect(days.map((day) => day.date)).toEqual([
            '2024-03-01',
            '2024-03-11',
            '2024-04-01',
            '2024-04-02',
        ]);
        expect(days[0]).toEqual({
            date: '2024-03-01',
            dateEpochMs: Date.UTC(2024, 2, 1),
            playCount: 4,
            totalMinutes: 6,
            uniqueArtists: 1,
            uniqueTracks: 2,
            maxSameTrackPlays: 3,
            // Over the three Spotify plays: the Deezer one can't answer.
            shuffleRate: 66.7,
            intentionalStopRate: 33.3,
            intentionalStartRate: 33.3,
            skipRate: 33.3,
            eveningRate: 75,
            meanListenHour: 18,
            repeatIntensity: 2,
        });
        expect(days[1]).toMatchObject({
            playCount: 1,
            shuffleRate: null,
            intentionalStopRate: null,
            intentionalStartRate: null,
            skipRate: null,
        });
    });

    it('narrows to a window', async () => {
        const range = { startDate: '2024-03-02', endDate: '2024-03-31' };
        expect((await getDayAnalysis(range)).map((day) => day.date)).toEqual(['2024-03-11']);
    });
});

describe('getTrackMonths', () => {
    it('counts in the unit asked for, a scrobble in plays only', async () => {
        const kite = async (measure: 'minutes' | 'plays') =>
            (await getTrackMonths(measure)).find((row) => row.track === 'Kite');
        expect(await kite('minutes')).toEqual({
            track: 'Kite',
            artist: 'Hollow Pines',
            month: '2024-04-01',
            value: 15,
        });
        expect((await kite('plays'))?.value).toBe(16);
    });
});
