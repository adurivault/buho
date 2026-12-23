import { describe, expect, it } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop } from '../registry';
import { readTitles } from './titles';

describe('the example export', () => {
    it('reads what was watched, and no trailer, deleted row or misdated one', async () => {
        const { viewings, unrecognisedFiles } = await readDrop(fixtureEntries('primeVideo'));

        expect(unrecognisedFiles).toBe(0);
        expect(
            viewings.map(({ profile, showTitle, season, episode, secondsWatched }) => [
                profile,
                showTitle,
                season,
                episode,
                secondsWatched,
            ])
        ).toEqual([
            ['Adult', 'The Harbour', 'Season 2', 'Low Tide', 2910],
            ['Adult', 'The Harbour', 'Season 2', 'Salt-Water', 720],
            ['Adult', 'Half-Light in Lisbon', null, null, 6067],
            ['Child', 'Captain Pebble', null, 'The Whale', 1335],
            ['Child', 'Captain Pebble', null, 'The Ferry', 1260],
        ]);
    });

    it('reads where, on what, and what started by itself', async () => {
        const { viewings } = await readDrop(fixtureEntries('primeVideo'));

        expect(
            viewings.map(({ device, deviceFamily, country, autoplayed }) => [
                device,
                deviceFamily,
                country,
                autoplayed,
            ])
        ).toEqual([
            ['Fire TV Stick 4K', 'TV', 'FR', false],
            ['Fire TV Stick 4K', 'TV', 'FR', true],
            ['Apple iPad13,4', 'Tablet', 'PT', false],
            ['Firefox', 'Computer', 'FR', false],
            ['Firefox', 'Computer', 'FR', true],
        ]);
    });

    it('turns the time, on UTC, into the reader’s own', async () => {
        const { viewings } = await readDrop(fixtureEntries('primeVideo'));
        const at = new Date('2024-03-02T20:05:10Z');
        expect(viewings[0].timestamp.slice(11, 13)).toBe(String(at.getHours()).padStart(2, '0'));
        expect(viewings[0].date).toBe(viewings[0].timestamp.slice(0, 10));
    });

    it.each([
        'Your Prime Video Viewing Activity/Viewing History.csv',
        'PrimeVideo.ViewingHistory/PrimeVideo.ViewingHistory.csv',
        'Digital.PrimeVideo.ViewingHistory/Digital.PrimeVideo.ViewingHistory.csv',
    ])('goes by the names the file has had: %s', async (path) => {
        const [entry] = fixtureEntries('primeVideo');
        const { viewings } = await readDrop([{ ...entry, path, name: path.split('/')[1] }]);
        expect(viewings).toHaveLength(5);
    });
});

describe('readTitles', () => {
    const read = (title: string, ...others: string[]) => readTitles([title, ...others]).get(title);

    it.each([
        ['Low Tide-The Harbour - Season 2', 'The Harbour', 'Season 2', 'Low Tide'],
        ['Épisode 1-Le Phare - Saison 1', 'Le Phare', 'Saison 1', 'Épisode 1'],
        ['Pilot-Rain Office S1', 'Rain Office', 'S1', 'Pilot'],
        ['Pilot-Rain Office, Season #1 (4K UHD)', 'Rain Office', 'Season #1', 'Pilot'],
        ['Auditions, Season 1', 'Auditions', 'Season 1', null],
        ['The Harbour - Season 2', 'The Harbour', 'Season 2', null],
    ])('reads the episode in "%s"', (title, showTitle, season, episode) => {
        expect(read(title)).toEqual({
            showTitle,
            kind: 'series',
            season,
            episode,
            episodeNumber: null,
        });
    });

    it('finds a series with a hyphen of its own by its other episodes', () => {
        const title = 'Webs-Moth-Man - Season 1';
        expect(read(title)).toMatchObject({ showTitle: 'Man' });
        expect(read(title, 'Lamps-Moth-Man - Season 1')).toMatchObject({
            showTitle: 'Moth-Man',
            episode: 'Webs',
        });
    });

    it('knows an episode without its season by the series', () => {
        expect(read('High Tide-The Harbour', 'Low Tide-The Harbour - Season 2')).toMatchObject({
            kind: 'series',
            showTitle: 'The Harbour',
            season: null,
            episode: 'High Tide',
        });
    });

    it.each(['Night Bus', 'Half-Light in Lisbon', 'Open Season 3', 'Moth-Man'])(
        'takes "%s" for a film',
        (title) => {
            expect(read(title, 'Crab-Man', 'Night Train')).toMatchObject({
                showTitle: title,
                kind: 'film',
                season: null,
            });
        }
    );
});
