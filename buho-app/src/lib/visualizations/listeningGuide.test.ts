import { describe, expect, it } from 'vitest';
import { localTimestamp } from '#lib/utils/dates.ts';
import type { DayPlay, StoredSpotifyRow } from '#lib/data/queries/listeningGuideQueries.ts';
import {
    EXAMPLE_ROW,
    MASKED_ADDRESS,
    busiestLane,
    clockLength,
    countryName,
    longestPlay,
    entryFromStoredRow,
    isThrownAway,
    monthsBetween,
    playMarks,
    presenceLanes,
    reasonShare,
    rowListing,
    summarisePlayLengths,
    utcStampOf,
    yearsCovered,
    appleReasonRows,
    appleRowListing,
    deezerRowListing,
    scrobbleListing,
    trackRows,
} from './listeningGuide';

describe('summarisePlayLengths', () => {
    it('splits the plays at 30 seconds, by count and by time', () => {
        const summary = summarisePlayLengths([
            { bin: 0, plays: 30, minutes: 1 },
            { bin: 5, plays: 10, minutes: 1 },
            { bin: 6, plays: 20, minutes: 18 },
            { bin: 40, plays: 40, minutes: 140 },
        ]);
        expect(summary.plays).toBe(100);
        expect(summary.short).toBe(40);
        expect(summary.shortShare).toBeCloseTo(0.4);
        expect(summary.shortTimeShare).toBeCloseTo(2 / 160);
    });

    it('says nothing rather than dividing by zero', () => {
        expect(summarisePlayLengths([])).toEqual({
            plays: 0,
            short: 0,
            shortShare: 0,
            shortTimeShare: 0,
        });
    });
});

describe('monthsBetween', () => {
    it('counts every month, across the turn of a year', () => {
        expect(monthsBetween('2023-11', '2024-02')).toEqual([
            '2023-11',
            '2023-12',
            '2024-01',
            '2024-02',
        ]);
    });

    it('gives nothing for a malformed bound', () => {
        expect(monthsBetween('', '2024-02')).toEqual([]);
    });
});

describe('presenceLanes', () => {
    const cells = [
        { kind: 'device' as const, lane: 'Windows', month: '2020-01', plays: 30 },
        { kind: 'device' as const, lane: 'Android', month: '2020-01', plays: 10 },
        { kind: 'device' as const, lane: 'Android', month: '2020-02', plays: 50 },
        { kind: 'device' as const, lane: 'macOS', month: '2019-12', plays: 5 },
        { kind: 'country' as const, lane: 'FR', month: '2020-01', plays: 40 },
    ];

    it('orders the lanes by their first month', () => {
        expect(presenceLanes(cells, 'device').map((lane) => lane.lane)).toEqual([
            'macOS',
            'Android',
            'Windows',
        ]);
    });

    it("shades each month by the lane's share of that month, within its kind", () => {
        const android = presenceLanes(cells, 'device').find((lane) => lane.lane === 'Android')!;
        expect(android.plays).toBe(60);
        expect(android.first).toBe('2020-01');
        expect(android.last).toBe('2020-02');
        expect(android.cells).toEqual([
            { month: '2020-01', plays: 10, share: 0.25 },
            { month: '2020-02', plays: 50, share: 1 },
        ]);
    });

    it('finds the lane with the most plays', () => {
        expect(busiestLane(presenceLanes(cells, 'device'))?.lane).toBe('Android');
        expect(busiestLane([])).toBeNull();
    });
});

describe('utcStampOf', () => {
    it("gives back the export's own stamp from the stored local time", () => {
        // The import writes the browser's wall-clock time; reading it back in the
        // same zone, whatever that zone is, returns the instant the export wrote.
        const stamp = '2024-03-14T07:52:31Z';
        expect(utcStampOf(localTimestamp(new Date(stamp)))).toBe(stamp);
    });

    it('leaves anything unreadable as it was', () => {
        expect(utcStampOf('not a time')).toBe('not a time');
    });
});

describe('the row, as the file holds it', () => {
    const stored: StoredSpotifyRow = {
        playedAt: '2024-03-14 08:52:31',
        msPlayed: 1_812_000,
        platform: 'ios',
        country: 'FR',
        track: 'Episode Forty',
        artist: 'The Long Walk',
        album: null,
        trackUri: 'spotify:episode:1',
        episodeName: 'Episode Forty',
        episodeShowName: 'The Long Walk',
        episodeUri: 'spotify:episode:1',
        reasonStart: 'clickrow',
        reasonEnd: 'endplay',
        shuffle: false,
        skipped: true,
        offline: false,
        incognitoMode: false,
        mediaType: 'podcast',
    };

    it('puts a podcast back under its episode fields', () => {
        const entry = entryFromStoredRow(stored);
        expect(entry.master_metadata_track_name).toBeNull();
        expect(entry.spotify_track_uri).toBeNull();
        expect(entry.episode_name).toBe('Episode Forty');
        expect(entry.spotify_episode_uri).toBe('spotify:episode:1');
    });

    it('leaves out what the table does not hold as the file wrote it', () => {
        const entry = entryFromStoredRow(stored);
        expect('skipped' in entry).toBe(false);
        expect('offline_timestamp' in entry).toBe(false);
    });

    it("prints the row in the file's order, as JSON does, and never an address", () => {
        const lines = rowListing(EXAMPLE_ROW);
        expect(lines[0].value).toBe('{');
        expect(lines[lines.length - 1].value).toBe('}');
        const fields = lines.slice(1, -1);
        expect(fields.map((line) => line.key)).toEqual(Object.keys(EXAMPLE_ROW));
        const line = (key: string) => fields.find((candidate) => candidate.key === key)!;
        expect(line('ts')).toMatchObject({ value: '"2024-03-14T07:52:31Z"', tone: 'string' });
        expect(line('ms_played')).toMatchObject({ value: '212040', tone: 'number' });
        expect(line('episode_name')).toMatchObject({ value: 'null', tone: 'null' });
        expect(line('ip_addr').value).toBe(`"${MASKED_ADDRESS}"`);
    });

    it('puts a comma after every field but the last', () => {
        const fields = rowListing(EXAMPLE_ROW).slice(1, -1);
        expect(fields.slice(0, -1).every((line) => line.comma)).toBe(true);
        expect(fields[fields.length - 1].comma).toBe(false);
    });

    it('reads each value out beside its line', () => {
        const notes = Object.fromEntries(
            rowListing(EXAMPLE_ROW, '14 March 2024, 08:52').map((line) => [line.key, line.note])
        );
        expect(notes.ts).toBe('Ended 14 March 2024, 08:52, your time');
        expect(notes.ms_played).toBe('Played for 3:32');
        expect(notes.reason_start).toBe('Started: the previous track finished');
        expect(notes.shuffle).toBe('Shuffle was off');
        expect(notes.incognito_mode).toBe('Not a private session');
        expect(rowListing(EXAMPLE_ROW).find((line) => line.key === 'ts')?.note).toBe(
            'When the play ended, in UTC'
        );
    });

    it('drops the fields a stored row cannot give back', () => {
        const keys = rowListing(entryFromStoredRow(stored)).map((line) => line.key);
        expect(keys).not.toContain('skipped');
        expect(keys).not.toContain('offline_timestamp');
        expect(keys).toContain('incognito_mode');
    });
});

describe('one day of plays', () => {
    const play = (overrides: Partial<DayPlay>): DayPlay => ({
        playedAt: '2024-03-14 08:00:00',
        endMinute: 480,
        msPlayed: 180_000,
        track: 'Low Light',
        artist: 'Marée Basse',
        reasonEnd: 'trackdone',
        source: 'spotify',
        ...overrides,
    });

    it('draws each play from its start to the end the export stamps', () => {
        const [mark] = playMarks([play({})]);
        expect(mark).toMatchObject({ id: '0', start: 477, end: 480 });
        expect(mark.title).toBe('Low Light');
        expect(mark.faint).toBe(false);
    });

    it('gives every play its own id, even plays stamped with the same second', () => {
        // Skipping fast: Spotify stamps several plays with one second.
        const marks = playMarks([
            play({ msPlayed: 800, reasonEnd: 'fwdbtn' }),
            play({ msPlayed: 600, reasonEnd: 'fwdbtn' }),
            play({}),
        ]);
        expect(new Set(marks.map((mark) => mark.id)).size).toBe(3);
    });

    it('sets back the plays thrown away, stopped early or under 30 seconds', () => {
        expect(isThrownAway(play({ reasonEnd: 'fwdbtn' }))).toBe(true);
        expect(isThrownAway(play({ msPlayed: 12_000 }))).toBe(true);
        expect(isThrownAway(play({}))).toBe(false);
        expect(playMarks([play({ msPlayed: 900_000, endMinute: 10 })])[0].start).toBe(0);
    });

    it('opens on the longest play of the day', () => {
        const plays = [
            play({ playedAt: 'a', msPlayed: 20_000 }),
            play({ playedAt: 'b', msPlayed: 300_000 }),
        ];
        expect(longestPlay(plays)).toBe(1);
        expect(longestPlay([])).toBe(-1);
    });
});

describe('reasonShare', () => {
    it('is a share of the plays that record a reason, and none without any', () => {
        const counts = [
            { reason: 'trackdone', plays: 60 },
            { reason: 'clickrow', plays: 40 },
        ];
        expect(reasonShare(counts, 'trackdone')).toBe(0.6);
        expect(reasonShare(counts, 'fwdbtn')).toBe(0);
        expect(reasonShare([], 'trackdone')).toBeNull();
    });
});

describe('yearsCovered', () => {
    it('counts both ends, and the years between them without a play', () => {
        const days = ['2015-03-13', '2015-04-01', '2019-03-14'].map((date) => ({ date, value: 1 }));
        expect(yearsCovered(days)).toEqual({ span: 5, silent: 3 });
        expect(yearsCovered([])).toEqual({ span: 0, silent: 0 });
    });
});

describe('formatting', () => {
    it('reads milliseconds as minutes and seconds', () => {
        expect(clockLength(212_040)).toBe('3:32');
        expect(clockLength(4_000)).toBe('0:04');
    });

    it('falls back to the code for a region it cannot name', () => {
        expect(countryName('not a region')).toBe('not a region');
        expect(countryName('JP').length).toBeGreaterThan(0);
    });
});

describe('the rows of the other services', () => {
    const play = {
        playedAt: '2024-04-04 14:00:00',
        track: 'Shoreline',
        artist: 'Paper Coast',
        album: 'Driftwood',
        isrc: null,
        ipAddr: '203.0.113.9',
        msPlayed: null,
        platform: 'web',
        country: null,
        reasonEnd: null,
    };

    it('prints Deezer’s −1 for a length it did not record, and masks the address', () => {
        const lines = deezerRowListing(play);
        const cell = (key: string) => lines.find((line) => line.key === key)!;
        expect(cell('Listening Time')).toMatchObject({ value: '-1' });
        expect(cell('Listening Time').note).toContain('−1');
        expect(cell('ISRC').value).toBe('None');
        expect(lines.map((line) => line.value).join(' ')).not.toContain('203.0.113.9');
    });

    it('writes a scrobble as valid JSON, its time back in seconds since 1970', () => {
        const text = scrobbleListing(play)
            .map(
                (line) =>
                    `${line.key === undefined ? '' : `"${line.key}": `}${line.key === 'image' ? '[]' : line.value}${line.comma ? ',' : ''}`
            )
            .join('\n');
        const scrobble = JSON.parse(text);
        expect(scrobble.artist['#text']).toBe('Paper Coast');
        expect(scrobble.name).toBe('Shoreline');
        expect(Number(scrobble.date.uts) * 1000).toBe(new Date('2024-04-04T14:00:00').getTime());
        expect(scrobble.url).toBe('https://www.last.fm/music/Paper+Coast/_/Shoreline');
    });

    it('writes an Apple Music play with its beginning, and Apple’s word for its end', () => {
        const lines = appleRowListing({ ...play, msPlayed: 65_000, reasonEnd: 'fwdbtn' });
        const cell = (key: string) => lines.find((line) => line.key === key)!.value;
        expect(cell('Event Start')).toBe('2024-04-04 13:58:55');
        expect(cell('Event End')).toBe('2024-04-04 14:00:00');
        expect(cell('End Reason Type')).toBe('TRACK_SKIPPED_FORWARDS');
        expect(lines.map((line) => line.value).join(' ')).not.toContain('203.0.113.9');
    });

    it('folds the rare reasons of Apple Music into one row', () => {
        const rows = appleReasonRows([
            { reason: 'trackdone', plays: 50 },
            { reason: 'playback_manually_paused', plays: 20 },
            ...['a', 'b', 'c', 'd', 'e'].map((reason) => ({ reason, plays: 6 })),
        ]);
        expect(rows).toHaveLength(7);
        expect(rows[0]).toMatchObject({
            label: 'the track finished',
            detail: 'NATURAL_END_OF_TRACK',
            share: 0.5,
        });
        expect(rows[1].detail).toBe('PLAYBACK_MANUALLY_PAUSED');
        expect(rows.at(-1)).toMatchObject({ label: 'other reasons', share: 0.06 });
        expect(appleReasonRows([])).toEqual([]);
    });

    it('ranks the tracks against the most played, the artist under each', () => {
        expect(
            trackRows([
                { track: 'Shoreline', artist: 'Paper Coast', plays: 120 },
                { track: 'Kite', artist: null, plays: 60 },
            ]).map((row) => [row.label, row.detail, row.share])
        ).toEqual([
            ['Shoreline', 'Paper Coast', 1],
            ['Kite', null, 0.5],
        ]);
    });
});
