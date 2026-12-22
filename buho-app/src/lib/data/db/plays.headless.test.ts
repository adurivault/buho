// What a play means once several services share the table, on the real engine:
// the rank of each play and the first one of each track span every service and
// every past import.
import { beforeEach, describe, expect, it } from 'vitest';
import { scalar, storeColumns, useHeadlessEngine } from './headless.testutil';
import { PLAYS_TABLE, dropTable, insertRows, query } from './index';
import { trackKeySql } from '../sql/trackKey';
import type { Play } from '#lib/types/play.ts';

useHeadlessEngine();

interface PlaySeed {
    source: 'spotify' | 'deezer';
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

beforeEach(() => dropTable('plays'));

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
