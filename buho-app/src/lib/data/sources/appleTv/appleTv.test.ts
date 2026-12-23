import { describe, expect, it } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop } from '../registry';
import { PEEK_LENGTH } from '../types';
import { appleTvParser } from './parser';

describe('the example export', () => {
    it('puts a sitting back in one piece, however many rows it takes', async () => {
        const { viewings, unrecognisedFiles } = await readDrop(fixtureEntries('appleTv'));

        expect(unrecognisedFiles).toBe(0);
        expect(
            viewings.map(({ title, showTitle, season, episode, episodeNumber, secondsWatched }) => [
                title,
                showTitle,
                season,
                episode,
                episodeNumber,
                secondsWatched,
            ])
        ).toEqual([
            [
                'Harvest Moon Garage: Season 1: Spark Plugs',
                'Harvest Moon Garage',
                'Season 1',
                'Spark Plugs',
                1,
                // Twenty minutes, a pause, then twenty-five.
                2700,
            ],
            [
                'Harvest Moon Garage: Season 1: Gearbox',
                'Harvest Moon Garage',
                'Season 1',
                'Gearbox',
                2,
                2820,
            ],
            ['A Short Winter', 'A Short Winter', null, null, null, 5520],
            ['Paper Boats', 'Paper Boats', null, null, null, 600],
        ]);
    });

    it('reads on what, and leaves unsaid what the file does not say', async () => {
        const { viewings } = await readDrop(fixtureEntries('appleTv'));

        expect(viewings.map(({ kind, deviceFamily }) => [kind, deviceFamily])).toEqual([
            ['series', 'TV'],
            ['series', 'TV'],
            ['film', 'Tablet'],
            ['film', 'Computer'],
        ]);
        for (const { profile, country, autoplayed } of viewings) {
            expect({ profile, country, autoplayed }).toEqual({
                profile: '',
                country: null,
                autoplayed: null,
            });
        }
    });

    it('turns the time, on UTC, into the reader’s own', async () => {
        const { viewings } = await readDrop(fixtureEntries('appleTv'));
        const at = new Date('2024-05-04T19:30:00Z');
        expect(viewings[0].timestamp.slice(11, 13)).toBe(String(at.getHours()).padStart(2, '0'));
        expect(viewings[0].date).toBe(viewings[0].timestamp.slice(0, 10));
    });
});

it('knows its file from the start of a header longer than what is peeked at', () => {
    const [entry] = fixtureEntries('appleTv');
    const header = ['Action Type', 'Content Title', ...Array(200).fill('Another Column')].join(',');
    expect(header.length).toBeGreaterThan(PEEK_LENGTH);
    expect(appleTvParser.match(entry, header.slice(0, PEEK_LENGTH))).toBe(1);
});
