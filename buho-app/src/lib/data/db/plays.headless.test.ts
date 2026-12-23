// What a play means once several services share the table, on the real engine:
// the rank of each play and the first one of each track span every service and
// every past import.
import { beforeEach, describe, expect, it } from 'vitest';
import { scalar, storeColumns, useHeadlessEngine } from './headless.testutil';
import { PLAYS_TABLE, dropTable, insertRows, query } from './index';
import { removeSource } from '../queries/inventory';
import { trackKeySql } from '../sql/trackKey';
import type { Play } from '#lib/types/play.ts';

useHeadlessEngine();

interface PlaySeed {
    source: 'spotify' | 'deezer' | 'lastfm';
    /** "2024-05-01 10:00:00" — a naive wall clock, as the app stores it. */
    at: string;
    track: string;
    artist: string;
    msPlayed?: number | null;
}

const importDrop = (seeds: PlaySeed[]) =>
    insertRows(
        PLAYS_TABLE,
        seeds.map(({ source, at, track, artist, msPlayed = 180_000 }): Play => {
            const timestamp = new Date(at.replace(' ', 'T'));
            return {
                source,
                timestamp,
                date: timestamp,
                msPlayed,
                trackName: track,
                artistName: artist,
                albumName: '',
                trackUri: null,
                isrc: null,
                platform: null,
                platformClean: 'Unknown',
                country: null,
                ipAddr: null,
                skipped: null,
                shuffle: null,
                offline: null,
                reasonStart: null,
                reasonEnd: null,
                episodeName: null,
                episodeShowName: null,
                episodeUri: null,
                incognitoMode: null,
                mediaType: 'track',
            };
        })
    );

const count = (where = 'TRUE') => scalar(`SELECT COUNT(*) FROM plays WHERE ${where}`);

const playCounts = async () =>
    (await query<{ playCount: number }>('SELECT play_count FROM plays ORDER BY timestamp')).map(
        (row) => row.playCount
    );

beforeEach(() => dropTable('play_records'));

describe('the play counters', () => {
    it('numbers a track chronologically', async () => {
        await importDrop([
            { source: 'spotify', at: '2024-05-01 12:00:00', track: 'A', artist: 'X' },
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'A', artist: 'X' },
            { source: 'spotify', at: '2024-05-01 11:00:00', track: 'A', artist: 'X' },
        ]);

        expect(await playCounts()).toEqual([1, 2, 3]);
    });

    it('flags exactly one first play per track', async () => {
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'A', artist: 'X' },
            { source: 'spotify', at: '2024-05-01 11:00:00', track: 'A', artist: 'X' },
            { source: 'spotify', at: '2024-05-01 12:00:00', track: 'B', artist: 'X' },
        ]);

        expect(await count('is_first_play')).toBe(2);
    });

    it('counts a track across both services, not once per service', async () => {
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'A', artist: 'X' },
            { source: 'deezer', at: '2024-05-01 11:00:00', track: 'A', artist: 'X' },
        ]);

        expect(await playCounts()).toEqual([1, 2]);
        expect(await count('is_first_play')).toBe(1);
    });

    it('moves the first play when an older import lands afterwards', async () => {
        // The whole reason the counters are rebuilt from the table: a Deezer
        // export reaching back to 2013 must demote the 2024 Spotify play that
        // was, until that drop, the earliest one on record.
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'A', artist: 'X' },
        ]);
        expect(await count('is_first_play')).toBe(1);

        await importDrop([
            { source: 'deezer', at: '2013-02-03 09:00:00', track: 'A', artist: 'X' },
        ]);

        expect(await count("is_first_play AND source = 'deezer'")).toBe(1);
        expect(await count('is_first_play')).toBe(1);
    });

    it('restarts numbering per track rather than continuing across them', async () => {
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'A', artist: 'X' },
            { source: 'spotify', at: '2024-05-01 11:00:00', track: 'B', artist: 'X' },
        ]);

        expect(await playCounts()).toEqual([1, 1]);
    });

    it('does not merge two artists that share a track title', async () => {
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'Alive', artist: 'X' },
            { source: 'deezer', at: '2024-05-01 11:00:00', track: 'Alive', artist: 'Y' },
        ]);

        expect(await count('is_first_play')).toBe(2);
    });

    it('matches the same song across services despite case and padding', async () => {
        // Title + artist is the only identifier the two exports share, so it is
        // folded before comparison — Deezer and Spotify capitalise differently.
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'On A Train', artist: 'Yuksek' },
            {
                source: 'deezer',
                at: '2024-05-01 11:00:00',
                track: ' on a train ',
                artist: 'YUKSEK',
            },
        ]);

        expect(await count('is_first_play')).toBe(1);
    });
});

describe('the shared track key', () => {
    it('groups the two services onto one track', async () => {
        await importDrop([
            { source: 'spotify', at: '2024-05-01 10:00:00', track: 'A', artist: 'X' },
            { source: 'deezer', at: '2024-05-01 11:00:00', track: 'A', artist: 'X' },
        ]);

        expect(await scalar(`SELECT COUNT(DISTINCT ${trackKeySql()}) c FROM plays`)).toBe(1);
    });

    it('keeps a play whose title is missing rather than dropping it', async () => {
        await storeColumns(PLAYS_TABLE, [
            { source: 'deezer', timestamp: '2024-05-01 10:00:00', ms_played: 1000 },
        ]);

        const [{ k }] = await query<{ k: string }>(`SELECT ${trackKeySql()} k FROM plays`);
        expect(k).toBe('__unknown_track__ :: __unknown_artist__');
    });
});

describe('a play whose duration Deezer never recorded', () => {
    it('is stored NULL and left out of the total', async () => {
        await importDrop([
            {
                source: 'deezer',
                at: '2024-05-01 10:00:00',
                track: 'A',
                artist: 'X',
                msPlayed: null,
            },
            {
                source: 'deezer',
                at: '2024-05-01 11:00:00',
                track: 'B',
                artist: 'X',
                msPlayed: 60_000,
            },
        ]);

        // Still two plays; only one of them contributes minutes.
        expect(await count()).toBe(2);
        expect(await scalar('SELECT SUM(ms_played) FROM plays')).toBe(60_000);
        expect(await count('ms_played IS NULL')).toBe(1);
    });
});

describe('a scrobble of a play another export has', () => {
    const scrobble = (at: string, track = 'A', artist = 'X'): PlaySeed => ({
        source: 'lastfm',
        at,
        track,
        artist,
        msPlayed: null,
    });
    /** Spotify dates a play from its end: this one started at 10:00. */
    const PLAY: PlaySeed = {
        source: 'spotify',
        at: '2024-05-01 10:03:00',
        track: 'A',
        artist: 'X',
    };

    it('counts once, whichever export came first', async () => {
        await importDrop([scrobble('2024-05-01 10:00:02')]);
        expect(await count()).toBe(1);
        await importDrop([PLAY]);
        expect(await count()).toBe(1);
        expect(await count("source = 'spotify'")).toBe(1);
        expect(await playCounts()).toEqual([1]);
        expect(await scalar('SELECT COUNT(*) FROM play_records')).toBe(2);
    });

    it('is recognised from its start alone, however the song is named', async () => {
        await importDrop([PLAY, scrobble('2024-05-01 10:00:04', 'Another name', 'X feat. Y')]);
        expect(await count()).toBe(1);
    });

    it('is recognised by its title when the song was paused on the way', async () => {
        // Twenty minutes went by between the start and the end of three minutes listened.
        await importDrop([
            { ...PLAY, at: '2024-05-01 10:23:00', track: 'A - Remastered 2011' },
            scrobble('2024-05-01 10:00:00', 'A (Remastered)'),
        ]);
        expect(await count()).toBe(1);
    });

    it('is recognised whichever end of the play Deezer dated', async () => {
        await importDrop([
            { ...PLAY, source: 'deezer', at: '2024-05-01 10:00:00' },
            scrobble('2024-05-01 10:00:01'),
            { ...PLAY, source: 'deezer', at: '2024-05-02 10:03:00' },
            scrobble('2024-05-02 10:00:01'),
        ]);
        expect(await count()).toBe(2);
    });

    it('stays when no other export has the play', async () => {
        await importDrop([
            PLAY,
            // Another song in the middle of it, the same song later that day.
            scrobble('2024-05-01 10:01:30', 'B'),
            scrobble('2024-05-01 15:00:00'),
        ]);
        expect(await count()).toBe(3);
        expect(await playCounts()).toEqual([1, 1, 2]);
    });

    it('is not taken for a play skipped before it began', async () => {
        await importDrop([
            { ...PLAY, at: '2024-05-01 10:00:00', msPlayed: 0 },
            scrobble('2024-05-01 10:00:02'),
        ]);
        expect(await count("source = 'lastfm'")).toBe(1);
    });

    it('comes back when that export is removed', async () => {
        await importDrop([PLAY, scrobble('2024-05-01 10:00:02')]);
        await removeSource('spotify');
        expect(await count()).toBe(1);
        expect(await playCounts()).toEqual([1]);
    });
});
