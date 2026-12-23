import { describe, expect, it } from 'vitest';
import { localTimestamp } from '#lib/utils/dates.ts';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop } from '../registry';
import { ArtistIndex } from './artists';
import { deviceFamily, instantOf, playsOf, stretchOf, PLAY_COLUMNS, type PlayRow } from './plays';

const row = (values: Partial<PlayRow>): PlayRow => ({
    ...(Object.fromEntries(PLAY_COLUMNS.map((column) => [column, ''])) as PlayRow),
    'Event Type': 'PLAY_END',
    'Event Start Timestamp': '2024-03-01T08:00:00.000Z',
    'Play Duration Milliseconds': '60000',
    'Song Name': 'Low Water',
    ...values,
});

const read = (...rows: Partial<PlayRow>[]) =>
    playsOf(
        rows.map((values) => stretchOf(row(values))).filter((stretch) => stretch !== null),
        new ArtistIndex()
    );

describe('the example export', () => {
    it('reads its songs on the clock of the listener, artists found in the other files', async () => {
        const { plays, unrecognisedFiles } = await readDrop(fixtureEntries('appleMusic'));

        expect(unrecognisedFiles).toBe(0);
        expect(
            plays.map((play) => [
                localTimestamp(play.timestamp),
                play.artistName,
                play.trackName,
                play.msPlayed,
                play.reasonEnd,
                play.platformClean,
            ])
        ).toEqual([
            ['2024-03-01 08:33:20', 'The Example Tides', 'Low Water', 200_000, 'trackdone', 'iOS'],
            // Paused, resumed, then skipped: one play.
            ['2024-03-01 08:35:10', 'The Example Tides', 'Rope, Knot', 99_000, 'fwdbtn', 'iOS'],
            // An artist with a dash in the name, on the next day of a summer clock.
            [
                '2024-07-09 00:04:00',
                'Sample - Sons',
                'Contour Lines',
                240_000,
                'trackdone',
                'macOS',
            ],
        ]);
        expect(plays.map((play) => play.skipped)).toEqual([false, true, false]);
        expect(plays.map((play) => play.shuffle)).toEqual([false, false, true]);
    });
});

describe('stretchOf', () => {
    it('leaves out what is not listening', () => {
        expect(stretchOf(row({ 'Event Type': 'LYRIC_DISPLAY' }))).toBeNull();
        expect(stretchOf(row({ 'Media Type': 'VIDEO' }))).toBeNull();
        expect(stretchOf(row({ 'Play Duration Milliseconds': '0' }))).toBeNull();
        expect(stretchOf(row({ 'Song Name': '' }))).toBeNull();
        expect(stretchOf(row({ 'Event Start Timestamp': '' }))).toBeNull();
    });

    it('reads an older row, with neither a type nor the same name for the song', () => {
        expect(
            stretchOf(row({ 'Event Type': '', 'Song Name': '', 'Content Name': 'Old Song' }))
        ).toMatchObject({ title: 'Old Song', playedMs: 60_000 });
    });
});

describe('playsOf', () => {
    it('keeps a song on repeat as so many plays', () => {
        const again = { 'Event Start Timestamp': '2024-03-01T08:01:01.000Z' };
        expect(read({ 'End Reason Type': 'NATURAL_END_OF_TRACK' }, again)).toHaveLength(2);
        expect(read({}, { ...again, 'Start Position In Milliseconds': '0' })).toHaveLength(2);
        expect(read({}, { ...again, 'Start Position In Milliseconds': '60000' })).toHaveLength(1);
    });

    it('never counts more than the song lasts, nor the same row twice', () => {
        const long = {
            'Play Duration Milliseconds': '900000',
            'Media Duration In Milliseconds': '180000',
        };
        const plays = read(long, long);
        expect(plays).toHaveLength(1);
        expect(plays[0].msPlayed).toBe(180_000);
    });
});

describe('ArtistIndex', () => {
    const play = { title: 'Home', album: '', container: '', day: '20240301' };

    it('tells apart two songs of a name by album, day, then how often they are named', () => {
        const index = new ArtistIndex();
        index.add('Home', 'First', { album: 'One' });
        index.add('Home', 'Second', { day: '20240301' });
        index.add('home', 'Third');
        index.add('Home', 'third');

        expect(index.find({ ...play, album: 'One' })).toBe('First');
        expect(index.find(play)).toBe('Second');
        expect(index.find({ ...play, day: '' })).toBe('Third');
        expect(index.find({ ...play, container: 'SECOND', album: 'One' })).toBe('Second');
    });

    it('falls back on whose record it was, and says nothing sooner than "various"', () => {
        const index = new ArtistIndex();
        expect(index.find({ ...play, container: 'Someone' })).toBe('Someone');
        expect(index.find({ ...play, container: 'Various Artists' })).toBeNull();
    });
});

it('reads times as UTC and devices as families', () => {
    expect(instantOf('2024-03-01T08:00:00.5Z')).toBe(Date.UTC(2024, 2, 1, 8, 0, 0, 500));
    expect(instantOf('2024-03-01 08:00:00')).toBe(Date.UTC(2024, 2, 1, 8));
    expect(instantOf('yesterday')).toBeNull();
    expect(deviceFamily('')).toBe('Unknown');
    expect(deviceFamily('Music/1.4 macOS/14.3 model/Mac14,2')).toBe('macOS');
    expect(deviceFamily('Music/3.1 iOS/17.3 model/iPhone15,2')).toBe('iOS');
    expect(deviceFamily('MusicKit JS Chrome Mac OS X')).toBe('Web');
    expect(deviceFamily('tvOS/17')).toBe('Other');
});
