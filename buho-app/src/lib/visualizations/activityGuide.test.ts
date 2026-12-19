import { describe, expect, it } from 'vitest';
import { parseActivityEntry } from '#lib/data/sources/googleActivity/parser.ts';
import type { DayEntry } from '#lib/data/queries/activityGuideQueries.ts';
import {
    EXAMPLE_SEARCH,
    EXAMPLE_VIDEO,
    busiestDay,
    countRows,
    entryMarks,
    entryTitle,
    focusDay,
    searchListing,
    serviceChoices,
    videoListing,
} from './activityGuide';

describe('the example entries', () => {
    it('are entries the parser reads: a search with a location, a video with its channel', () => {
        const search = parseActivityEntry(EXAMPLE_SEARCH);
        expect([search?.service, search?.action, search?.label]).toEqual([
            'search',
            'searched',
            'bike repair near me',
        ]);
        const video = parseActivityEntry(EXAMPLE_VIDEO);
        expect([video?.service, video?.action, video?.label, video?.secondary]).toEqual([
            'youtube',
            'watched',
            'How Tides Work',
            'Ocean Notes',
        ]);
    });
});

describe('the listings', () => {
    const search = searchListing();
    const video = videoListing();
    const note = (lines: typeof search, key: string) =>
        lines.find((line) => line.key === key)?.note;

    it('open and close one entry, and keep a list of plain values on one line', () => {
        expect(search[0].value).toBe('{');
        expect(search.at(-1)!.value).toBe('}');
        expect(search.find((line) => line.key === 'products')).toMatchObject({
            value: '["Search"]',
            comma: true,
        });
    });

    it('say what the search holds beside its fields', () => {
        expect(note(search, 'title')).toBe('What you typed');
        expect(note(search, 'activityControls')).toBe('The setting it was saved under');
        expect(note(search, 'locationInfos')).toBe('Your approximate location');
        expect(note(search, 'source')).toBe('Its source');
    });

    it('say, beside the video, what is missing', () => {
        expect(note(video, 'name')).toBe('The channel');
        expect(note(video, 'time')).toBe('When. No duration anywhere.');
    });
});

describe('entryTitle', () => {
    it('puts the verb back the way Takeout writes it', () => {
        expect(entryTitle('searched', 'bike repair')).toBe('Searched for bike repair');
        expect(entryTitle('directions', 'Station')).toBe('Directions to Station');
        expect(entryTitle('other', 'Something Google said')).toBe('Something Google said');
    });
});

describe('serviceChoices', () => {
    it('offers all of them, then the services with the most entries', () => {
        const services = ['youtube', 'search', 'maps', 'chrome', 'discover'].map(
            (service, index) => ({ service, entries: 10 - index })
        );
        expect(serviceChoices(services).map((choice) => choice.key)).toEqual([
            'all',
            'youtube',
            'search',
            'maps',
            'chrome',
        ]);
        expect(serviceChoices(services)[1].label).toBe('YouTube');
    });
});

describe('rows', () => {
    it('draws each count against the first', () => {
        const rows = countRows([
            { name: 'Ocean Notes', entries: 4 },
            { name: 'Rope Hours', entries: 1 },
        ]);
        expect(rows.map((row) => row.share)).toEqual([1, 0.25]);
        expect(rows[0].figure).toBe((4).toLocaleString());
    });
});

describe('entryMarks', () => {
    const entry = (overrides: Partial<DayEntry>): DayEntry => ({
        at: '2024-03-01 20:10:00',
        minute: 1210,
        service: 'youtube',
        action: 'watched',
        label: 'How Tides Work',
        secondary: 'Ocean Notes',
        isAd: false,
        ...overrides,
    });

    it('ticks each entry with its title, and draws the ads pale', () => {
        const [video, ad] = entryMarks([entry({}), entry({ isAd: true, label: 'Big Sale' })]);
        expect(video).toMatchObject({
            title: '20:10 · YouTube',
            lines: ['Watched How Tides Work', 'Ocean Notes'],
            faint: false,
        });
        expect(ad.faint).toBe(true);
        expect(ad.lines).toContain('An ad');
    });
});

describe('days', () => {
    const days = Array.from({ length: 21 }, (_, index) => ({
        date: `2024-03-${String(index + 1).padStart(2, '0')}`,
        entries: index === 20 ? 900 : index + 1,
    }));

    it('opens on a full day, not the record, and finds the record', () => {
        expect(focusDay(days)).toBe('2024-03-18');
        expect(busiestDay(days)).toEqual({ date: '2024-03-21', entries: 900 });
        expect(focusDay([])).toBeNull();
    });
});
