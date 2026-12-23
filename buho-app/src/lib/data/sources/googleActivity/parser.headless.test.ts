// The guide's YouTube and Search figures, for the same day of an invented
// account exported in English and in other languages: they have to agree.
import { describe, it, expect } from 'vitest';
import { useHeadlessEngine } from '#lib/data/db/headless.testutil.ts';
import { GOOGLE_ACTIVITY_TABLE, insertRows } from '#lib/data/db/index.ts';
import {
    getActivitySummary,
    getSearchNames,
    getYouTubeNames,
} from '#lib/data/queries/activityGuideQueries.ts';
import type { RawMyActivityEntry } from '#lib/types/googleActivity.ts';
import { googleActivityParser } from './parser';

useHeadlessEngine();

interface Wording {
    /** The day its entries are on, so that each language is read apart. */
    date: string;
    search: string;
    watched: (title: string) => string;
    liked: (title: string) => string;
    searched: (query: string) => string;
    visited: (page: string) => string;
    ad: string;
}

const ENGLISH: Wording = {
    date: '2024-03-01',
    search: 'Search',
    watched: (title) => `Watched ${title}`,
    liked: (title) => `Liked ${title}`,
    searched: (query) => `Searched for ${query}`,
    visited: (page) => `Visited ${page}`,
    ad: 'From Google Ads',
};

const OTHERS: [string, Wording][] = [
    [
        'French',
        {
            date: '2024-03-02',
            search: 'Recherche',
            watched: (title) => `Vous avez regardé ${title}`,
            liked: (title) => `A aimé ${title}`,
            searched: (query) => `Vous avez recherché ${query}`,
            visited: (page) => `Vous avez consulté ${page}`,
            ad: 'Des annonces Google',
        },
    ],
    [
        'German',
        {
            date: '2024-03-03',
            search: 'Google Suche',
            watched: (title) => `${title} angesehen`,
            liked: (title) => `Mit "Mag ich" bewertet: ${title}`,
            searched: (query) => `Gesucht nach: ${query}`,
            visited: (page) => `${page} aufgerufen`,
            ad: 'Xyz Google Ads',
        },
    ],
    [
        // Only the watched sentence is known: the rest comes from the links.
        'Portuguese',
        {
            date: '2024-03-04',
            search: 'Xyz',
            watched: (title) => `Assistiu a ${title}`,
            liked: (title) => `Xyz ${title}`,
            searched: (query) => `Xyz ${query}`,
            visited: (page) => `Xyz ${page}`,
            ad: 'Xyz Google Ads',
        },
    ],
];

function entriesIn(words: Wording): RawMyActivityEntry[] {
    const at = (minute: number) => `${words.date}T12:${minute}:00.000Z`;
    const video = (title: string, id: string, minute: number): RawMyActivityEntry => ({
        header: 'YouTube',
        title,
        titleUrl: `https://www.youtube.com/watch?v=${id}`,
        subtitles: [{ name: 'Ocean Notes', url: 'https://www.youtube.com/channel/example' }],
        time: at(minute),
        products: ['YouTube'],
    });
    const search = (title: string, titleUrl: string, minute: number): RawMyActivityEntry => ({
        header: words.search,
        title,
        titleUrl,
        time: at(minute),
        products: [words.search],
    });
    return [
        video(words.watched('How Tides Work'), 'tide0001', 10),
        video(words.watched('How Tides Work'), 'tide0001', 11),
        video(words.liked('How Tides Work'), 'tide0001', 12),
        { ...video(words.watched('Big Sale'), 'sale0001', 13), details: [{ name: words.ad }] },
        search(words.searched('bike repair'), 'https://www.google.com/search?q=bike+repair', 20),
        search(
            words.visited('Fix your chain'),
            'https://www.google.com/url?q=https://www.example.org/chain',
            21
        ),
    ];
}

async function figures(words: Wording) {
    const content = JSON.stringify(entriesIn(words));
    const { activity = [] } = await googleActivityParser.parse(
        [
            {
                path: 'MyActivity.json',
                name: 'MyActivity.json',
                peek: async (length) => content.slice(0, length),
                text: async () => content,
                bytes: async () => new TextEncoder().encode(content),
            },
        ],
        { paths: [], hasPathSegment: () => false }
    );
    await insertRows(GOOGLE_ACTIVITY_TABLE, activity);
    const day = { startDate: words.date, endDate: words.date };
    return {
        services: (await getActivitySummary(day)).services,
        youtube: await getYouTubeNames(8, day),
        search: await getSearchNames(8, day),
    };
}

describe('the same activity in another language', () => {
    it.each(OTHERS)('gives the guide the same figures in %s', async (_language, words) => {
        const english = await figures(ENGLISH);
        expect(english.youtube).toMatchObject({ watched: 2, videos: 1, ads: 1 });
        expect(english.search).toMatchObject({ made: 1, siteCount: 1 });
        expect(await figures(words)).toEqual(english);
    });
});
