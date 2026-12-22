// @vitest-environment node
//
// The listening guide's queries against the real DuckDB engine.
//
// The rows go in through the parsers and the table's own staging spec, so what
// the guide counts is what an import actually stores: a scrobble with no
// duration and no device, a podcast filed under its episode, Spotify's `ZZ`
// for a country it could not place. Times sit at midday UTC so the stored
// local dates do not move with the time zone the suite runs in.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { PLAYS_TABLE, formatLocalTimestamp, playCountsSql } from '../db';
import { parseSpotifyData } from '../sources/spotify/parse';
import { parseLastfmScrobbles } from '../sources/lastfm/parse';
import type { RawSpotifyEntry } from '../sources/spotify/types';
import { getAllConnectablePoints } from './behaviorQueries';
import { getHourWeekdayMinutes } from './temporalQueries';
import { getTopArtistsMonthly } from './artistQueries';
import { getMonthlyDiscoveryCohorts } from './discoveryQueries';
import {
    getDayPlays,
    getListeningSummary,
    getPlayFlags,
    getPlayLengthBins,
    getPlayReasons,
    getPlaysBySource,
    getPresenceByMonth,
    getStoredPlay,
    getStoredSpotifyRow,
    getTopTracks,
} from './listeningGuideQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

const entry = (overrides: Partial<RawSpotifyEntry>): RawSpotifyEntry => ({
    ts: '2024-03-01T12:00:00Z',
    platform: 'android',
    ms_played: 180_000,
    conn_country: 'FR',
    ip_addr: '192.0.2.1',
    master_metadata_track_name: 'Low Light',
    master_metadata_album_artist_name: 'Marée Basse',
    master_metadata_album_album_name: 'Estran',
    spotify_track_uri: 'spotify:track:aaa',
    episode_name: null,
    episode_show_name: null,
    spotify_episode_uri: null,
    reason_start: 'clickrow',
    reason_end: 'trackdone',
    shuffle: false,
    skipped: false,
    offline: false,
    offline_timestamp: null,
    incognito_mode: false,
    ...overrides,
});

const SPOTIFY = [
    entry({}),
    entry({
        ts: '2024-03-01T12:03:30Z',
        ms_played: 4_000,
        master_metadata_track_name: 'Undertow',
        reason_start: 'trackdone',
        reason_end: 'fwdbtn',
        shuffle: true,
    }),
    entry({
        ts: '2024-04-02T12:00:00Z',
        platform: 'iOS 17.4 (iPhone15,2)',
        ms_played: 700_000,
        conn_country: 'JP',
        master_metadata_track_name: 'Kite',
        master_metadata_album_artist_name: 'Sable Noir',
        reason_start: 'fwdbtn',
        offline: true,
        incognito_mode: true,
    }),
    entry({
        ts: '2024-04-03T12:00:00Z',
        platform: 'web_player',
        ms_played: 1_800_000,
        conn_country: 'ZZ',
        master_metadata_track_name: null,
        master_metadata_album_artist_name: null,
        master_metadata_album_album_name: null,
        spotify_track_uri: null,
        episode_name: 'Episode Forty',
        episode_show_name: 'The Long Walk',
        spotify_episode_uri: 'spotify:episode:bbb',
        reason_start: 'appload',
        reason_end: 'endplay',
    }),
];

const SCROBBLE_AT = Date.UTC(2024, 3, 4, 12, 0, 0) / 1000;

const literal = (value: unknown) =>
    value === null || value === undefined
        ? 'NULL'
        : typeof value === 'string'
          ? `'${value.replace(/'/g, "''")}'`
          : typeof value === 'boolean'
            ? String(value).toUpperCase()
            : String(value);

beforeAll(async () => {
    ({ db, conn } = await openHeadlessDuckDB());
    runQuery.mockImplementation(headlessQuery(conn));

    const plays = [
        ...parseSpotifyData(SPOTIFY),
        ...parseLastfmScrobbles([
            [
                {
                    artist: { mbid: '', '#text': 'Paper Coast' },
                    album: { mbid: '', '#text': 'Driftwood' },
                    name: 'Shoreline',
                    streamable: '0',
                    url: 'https://www.last.fm/music/Paper+Coast/_/Shoreline',
                    date: { uts: String(SCROBBLE_AT), '#text': '04 Apr 2024, 12:00' },
                },
            ],
        ]),
    ];
    conn.query(`CREATE TABLE plays (${PLAYS_TABLE.schema})`);
    const rows = plays.map((play) => PLAYS_TABLE.toRecord(play) as Record<string, unknown>);
    const columns = Object.keys(rows[0]);
    conn.query(
        `INSERT INTO plays (${columns.join(', ')}) VALUES ${rows
            .map((row) => `(${columns.map((column) => literal(row[column])).join(', ')})`)
            .join(', ')}`
    );
    conn.query(playCountsSql('plays'));
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

describe('getPlayLengthBins', () => {
    it('bins the plays that record a length, capping the long ones at ten minutes', async () => {
        expect(await getPlayLengthBins('spotify')).toEqual([
            { bin: 0, plays: 1, minutes: 4_000 / 60_000 },
            { bin: 36, plays: 1, minutes: 3 },
            { bin: 120, plays: 2, minutes: 2_500_000 / 60_000 },
        ]);
    });
});

describe('getPlayReasons', () => {
    it('counts both reasons, most common first, and nothing for a scrobble', async () => {
        const reasons = await getPlayReasons('spotify');
        expect(reasons.start).toEqual(
            [
                { reason: 'clickrow', plays: 1 },
                { reason: 'fwdbtn', plays: 1 },
                { reason: 'trackdone', plays: 1 },
                { reason: 'appload', plays: 1 },
            ].sort((a, b) => a.reason.localeCompare(b.reason))
        );
        expect(reasons.end[0]).toEqual({ reason: 'trackdone', plays: 2 });
        expect(reasons.end).toHaveLength(3);
    });
});

describe('getPresenceByMonth', () => {
    it('lays devices and countries out by month, leaving out the unnamed ones', async () => {
        const cells = await getPresenceByMonth('spotify');
        const of = (kind: string) =>
            cells
                .filter((cell) => cell.kind === kind)
                .map(({ lane, month, plays }) => `${lane} ${month} ${plays}`)
                .sort();
        // The scrobble names no device, and `ZZ` is Spotify's "could not place it".
        expect(of('device')).toEqual(['Android 2024-03 2', 'Web 2024-04 1', 'iOS 2024-04 1']);
        expect(of('country')).toEqual(['FR 2024-03 2', 'JP 2024-04 1']);
    });
});

describe('getPlayFlags', () => {
    it('counts each flag over the rows that record it', async () => {
        expect(await getPlayFlags('spotify')).toEqual({
            shuffle: { known: 4, on: 1 },
            offline: { known: 4, on: 1 },
            incognito: { known: 4, on: 1 },
        });
    });
});

describe('getDayPlays', () => {
    it("lists one day's plays in order, each with how long it played", async () => {
        const plays = await getDayPlays('spotify', '2024-03-01');
        const local = (iso: string) => new Date(iso);
        const minuteOf = (iso: string) =>
            local(iso).getHours() * 60 + local(iso).getMinutes() + local(iso).getSeconds() / 60;
        expect(plays.map((play) => play.track)).toEqual(['Low Light', 'Undertow']);
        expect(plays[0]).toMatchObject({
            msPlayed: 180_000,
            reasonEnd: 'trackdone',
            source: 'spotify',
        });
        expect(plays[1]).toMatchObject({ msPlayed: 4_000, reasonEnd: 'fwdbtn' });
        expect(plays[1].endMinute).toBeCloseTo(minuteOf(SPOTIFY[1].ts));
    });

    it('has nothing for a day without music', async () => {
        expect(await getDayPlays('spotify', '2023-01-01')).toEqual([]);
    });
});

describe('getStoredSpotifyRow', () => {
    it('finds the Spotify row stored at that local time', async () => {
        const row = await getStoredSpotifyRow(formatLocalTimestamp(new Date(SPOTIFY[2].ts)));
        expect(row).toMatchObject({
            track: 'Kite',
            artist: 'Sable Noir',
            platform: 'iOS 17.4 (iPhone15,2)',
            country: 'JP',
            offline: true,
            incognitoMode: true,
            mediaType: 'track',
            msPlayed: 700_000,
        });
    });

    it('has nothing for a play another service recorded', async () => {
        const at = formatLocalTimestamp(new Date(SCROBBLE_AT * 1000));
        expect(await getStoredSpotifyRow(at)).toBeNull();
    });

    it('binds the time as a value, never as SQL', async () => {
        expect(await getStoredSpotifyRow("2024-03-01' OR '1'='1")).toBeNull();
    });
});

describe('getListeningSummary', () => {
    it('counts one service’s plays and their days', async () => {
        const summary = await getListeningSummary('spotify');
        expect(summary.plays).toBe(4);
        expect(summary.firstDate).toBe('2024-03-01');
        expect(summary.unknownLength).toBe(0);
        expect(summary.tracks).toBe(4);
    });

    it('counts a scrobble as a play of unknown length', async () => {
        expect(await getListeningSummary('lastfm')).toMatchObject({
            plays: 1,
            days: 1,
            firstDate: '2024-04-04',
            lastDate: '2024-04-04',
            unknownLength: 1,
            isrcs: 0,
        });
    });
});

describe('one service at a time', () => {
    it('counts the plays of each service', async () => {
        const counts = await getPlaysBySource();
        expect(counts.sort((a, b) => a.source.localeCompare(b.source))).toEqual([
            { source: 'lastfm', rows: 1 },
            { source: 'spotify', rows: 4 },
        ]);
    });

    it('keeps a scrobble out of Spotify’s figures and Spotify’s out of Last.fm’s', async () => {
        expect(await getPlayLengthBins('lastfm')).toEqual([]);
        expect(
            await getDayPlays(
                'spotify',
                formatLocalTimestamp(new Date(SCROBBLE_AT * 1000)).slice(0, 10)
            )
        ).toEqual([]);
        expect(
            (await getAllConnectablePoints(undefined, 'lastfm')).map(
                (point) => point.metadata.track
            )
        ).toEqual(['Shoreline']);
        expect((await getAllConnectablePoints()).length).toBe(5);
        const cells = await getHourWeekdayMinutes(undefined, 'lastfm');
        expect(cells.reduce((sum, cell) => sum + cell.plays, 0)).toBe(1);
    });

    it('binds the service in both halves of the queries that read the table twice', async () => {
        const artists = await getTopArtistsMonthly(1, 'plays', undefined, 'lastfm');
        expect(artists.map((row) => row.artist)).toEqual(['Paper Coast']);
        const cohorts = await getMonthlyDiscoveryCohorts(undefined, 'lastfm');
        expect(cohorts).toEqual([{ month: '2024-04-01', cohort: '2024-04-01', plays: 1 }]);
    });

    it('finds the play stored at that local time, on that service only', async () => {
        const at = formatLocalTimestamp(new Date(SCROBBLE_AT * 1000));
        expect(await getStoredPlay('lastfm', at)).toMatchObject({
            track: 'Shoreline',
            artist: 'Paper Coast',
            album: 'Driftwood',
            msPlayed: null,
        });
        expect(await getStoredPlay('spotify', at)).toBeNull();
    });

    it('ranks one service’s tracks', async () => {
        expect(await getTopTracks('lastfm')).toEqual([
            { track: 'Shoreline', artist: 'Paper Coast', plays: 1 },
        ]);
    });
});

describe('a window', () => {
    it('narrows every figure to its days', async () => {
        const all = await getListeningSummary('spotify');
        const first = all.firstDate!;
        const range = { startDate: first, endDate: first };
        const one = await getListeningSummary('spotify', range);
        expect(one).toMatchObject({ days: 1, firstDate: first, lastDate: first });
        expect(one.plays).toBe((await getDayPlays('spotify', first)).length);

        const count = (rows: { plays: number }[]) => rows.reduce((sum, row) => sum + row.plays, 0);
        expect(count(await getPlayLengthBins('spotify', range))).toBe(
            one.plays - one.unknownLength
        );
        expect(count((await getPlayReasons('spotify', range)).start)).toBeLessThanOrEqual(
            one.plays
        );
        expect(count(await getTopTracks('spotify', 100, range))).toBeLessThanOrEqual(one.plays);
        expect((await getPlayFlags('spotify', range)).shuffle.known).toBeLessThanOrEqual(one.plays);
        const presence = await getPresenceByMonth('spotify', range);
        expect(presence.every((cell) => cell.month === first.slice(0, 7))).toBe(true);
    });

    it('holds nothing outside the export', async () => {
        const range = { startDate: '1990-01-01', endDate: '1990-12-31' };
        expect((await getListeningSummary('spotify', range)).plays).toBe(0);
        expect(await getPlayReasons('spotify', range)).toEqual({ start: [], end: [] });
    });
});
