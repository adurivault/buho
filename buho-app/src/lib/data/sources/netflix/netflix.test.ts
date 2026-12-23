import { describe, expect, it } from 'vitest';
import { fixtureEntries } from '../fixtures.testutil';
import { readDrop } from '../registry';
import { deviceFamily, readDuration } from './parser';
import { readTitle } from './titles';

describe('the example export', () => {
    it('reads what was watched, and neither the trailer nor the title closed at once', async () => {
        const { viewings, unrecognisedFiles } = await readDrop(fixtureEntries('netflix'));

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
            ['Robin', 'The Harbour', 'Season 2', 'Low Tide', 2910],
            ['Robin', 'The Harbour', 'Season 2', 'Salt, Rope and Rain', 720],
            ['Robin', 'Two Weeks in Lisbon', null, null, 6067],
            ['Sacha', 'Captain Pebble', 'Pebble at Sea', 'The Whale', 1335],
        ]);
    });

    it('reads where, on what, and what started by itself', async () => {
        const { viewings } = await readDrop(fixtureEntries('netflix'));

        expect(
            viewings.map(({ deviceFamily, country, autoplayed }) => [
                deviceFamily,
                country,
                autoplayed,
            ])
        ).toEqual([
            ['TV', 'FR', false],
            ['TV', 'FR', true],
            ['Tablet', 'PT', false],
            ['Computer', 'FR', false],
        ]);
    });

    it('turns the time, on UTC, into the reader’s own', async () => {
        const { viewings } = await readDrop(fixtureEntries('netflix'));
        const at = new Date('2024-03-02T20:05:10Z');
        expect(viewings[0].timestamp.slice(11, 13)).toBe(String(at.getHours()).padStart(2, '0'));
        expect(viewings[0].date).toBe(viewings[0].timestamp.slice(0, 10));
    });
});

describe('readTitle', () => {
    it.each([
        [
            'The Harbour: Season 2: Low Tide (Episode 3)',
            { showTitle: 'The Harbour', season: 'Season 2', episode: 'Low Tide', episodeNumber: 3 },
        ],
        [
            'Le Phare : Saison 1: Épisode 4 (Épisode 4)',
            { showTitle: 'Le Phare', season: 'Saison 1', episode: 'Épisode 4', episodeNumber: 4 },
        ],
        // A series whose own name holds a colon.
        [
            'North: The Long Road: Season 1: Ice (Episode 2)',
            {
                showTitle: 'North: The Long Road',
                season: 'Season 1',
                episode: 'Ice',
                episodeNumber: 2,
            },
        ],
        [
            'Nine Days: Limited Series: Monday',
            {
                showTitle: 'Nine Days',
                season: 'Limited Series',
                episode: 'Monday',
                episodeNumber: null,
            },
        ],
        // A season that goes by a name.
        [
            'Tides: Tides 2: Chapter One: The Reef (Episode 1)',
            {
                showTitle: 'Tides',
                season: 'Tides 2',
                episode: 'Chapter One: The Reef',
                episodeNumber: 1,
            },
        ],
        // No season at all.
        [
            'Small Kitchens: Bread (Episode 6)',
            { showTitle: 'Small Kitchens', season: null, episode: 'Bread', episodeNumber: 6 },
        ],
    ])('reads the episode in "%s"', (title, parts) => {
        expect(readTitle(title)).toEqual({ kind: 'series', ...parts });
    });

    it.each(['Two Weeks in Lisbon', 'The Last Ferry: Homecoming', 'Season of Rain'])(
        'takes "%s" for a film',
        (title) => {
            expect(readTitle(title)).toMatchObject({
                showTitle: title,
                kind: 'film',
                season: null,
            });
        }
    );
});

it('sorts the devices, a Chromecast apart from Chrome', () => {
    expect(
        ['Google Chromecast V3 Streaming Stick', 'Netflix Chrome MAC (Cadmium)', 'PS4', 'iPhone XR']
            .concat(
                'Android DefaultWidevineL3Phone Android Phone',
                'Sony Android TV 2017',
                'Frobnicator'
            )
            .map(deviceFamily)
    ).toEqual(['TV', 'Computer', 'Console', 'Phone', 'Phone', 'TV', 'Other']);
});

it('reads a length, and nothing that is not one', () => {
    expect(readDuration('01:41:07')).toBe(6067);
    expect(readDuration('')).toBeNull();
});
