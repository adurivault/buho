import type { Path } from '$app/types';
import type { ModuleId } from '#lib/data/modules.ts';
import { CATALOG_SOURCES, type CatalogSource } from '#lib/data/sources/catalog.ts';
import { MODULE_SHOTS, type Shot } from '#lib/shots.ts';

/**
 * The viewer pages: one per export, for whoever already has the file and is
 * looking for something to open it with.
 *
 * An export has three pages, each answering another question. `/sources/<id>`
 * is how to get it, its guides are what is in it, and `/viewer/<id>` is where
 * to open it and what comes up. A viewer states that in words of its own and
 * links to the other two, rather than repeating them.
 *
 * Adding a viewer is adding an entry here: the route, the sitemap and the link
 * from the source's page all follow from this list.
 */

/** One thing the export becomes: a module it fills, and what that looks like. */
export interface ViewerPart {
    module: ModuleId;
    title: string;
    body: string;
    /** The module's explorer, drawn from the demo. */
    shot: Shot;
    /** What the picture shows, for someone who cannot see it. */
    alt: string;
    /** Under the picture: whose data it is. The captures are all of invented data. */
    caption: string;
}

export interface ViewerQuestion {
    question: string;
    answer: string;
    link?: { href: Path; hash?: string; label: string };
}

export interface Viewer {
    /** The export's catalog id, and the page's address. */
    id: string;
    title: string;
    /** The tab's title, and the one a search result shows. */
    seoTitle: string;
    /** Within 160 characters, past which results cut it off. */
    description: string;
    lede: string;
    drop: { title: string; pickTitle: string; hint: string };
    parts: ViewerPart[];
    /**
     * The sample to open for someone with no file at hand: a module whose demo
     * is this very export's, and one that builds in a few seconds. A watch's
     * heart rate is a million readings and takes ten, and the sample positions
     * are a Google Timeline.
     */
    demo?: { label: string; module: ModuleId };
    questions: ViewerQuestion[];
}

export const VIEWERS: Viewer[] = [
    {
        id: 'garmin',
        title: 'Garmin data viewer',
        seoTitle: 'Garmin data viewer: open the full export .zip — Buho',
        description:
            'Open the .zip from Garmin’s Export Your Data and see its GPS tracks, steps and heart rate as charts. Free, no account, and nothing is uploaded.',
        lede: 'Drop the .zip Garmin sent you and see what your watch recorded over the years: heart rate, steps and GPS tracks. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Garmin export here',
            pickTitle: 'Pick your Garmin export',
            hint: 'The .zip as it arrives, the unzipped folder, or loose .fit files.',
        },
        parts: [
            {
                module: 'health',
                title: 'Heart rate, stress and sleep',
                body: 'The watch writes a reading every few minutes, day and night. Here each day is a column and each five minutes a row, so years of heart rate fit in one picture. Switch it to stress, breathing, heart rate variability or sleep, or zoom into a few weeks.',
                shot: MODULE_SHOTS.health.main,
                alt: 'Four years of heart rate as a grid, one column per day, from blue at night to red during exercise',
                caption: 'Four years of an invented watch.',
            },
            {
                module: 'steps',
                title: 'Steps by the hour',
                body: 'The export has many small counts a day, not only a daily total. So you can see at what time you walk, how fast, and how many of your steps are running, then filter by hour, weekday or year.',
                shot: MODULE_SHOTS.steps.main,
                alt: 'Every walk of four years, placed by date and time of day, with totals per hour and per month',
                caption: 'The same invented watch.',
            },
            {
                module: 'positions',
                title: 'GPS tracks on one map',
                body: 'Every activity recorded outdoors, all on the same map, with a position every second or two. Filter by sport, speed, hour or year. Treadmill and pool sessions have no position, so they are not on it.',
                shot: MODULE_SHOTS.positions.side,
                alt: 'A city map with several years of routes drawn over it',
                caption: 'The same map, with an invented Google Timeline.',
            },
        ],
        demo: { label: 'Try it with sample steps', module: 'steps' },
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From your Garmin account, under Export Your Data. The email with the .zip usually arrives within a few hours.',
                link: { href: 'sources/garmin', label: 'How to request it' },
            },
            {
                question: 'Do I have to unzip it?',
                answer: 'No. The .zip has another one inside, with about ten thousand .fit files. Buho opens both.',
            },
            {
                question: 'Can I open a single .fit file?',
                answer: 'Yes, one or several. An activity goes on the map if it was recorded with GPS. An all-day monitoring file has steps and heart rate.',
            },
            {
                question: 'Is my data uploaded?',
                answer: 'No. The files are read in your browser and go nowhere. Close the tab and they are gone from Buho.',
                link: { href: 'faq', hash: 'verify', label: 'How to check' },
            },
            {
                question: 'Does it work with my watch?',
                answer: 'It should with any device that syncs to Garmin Connect. What you see depends on what the device records: a bike computer has tracks but no steps, and an older watch may have no stress or breathing.',
            },
            {
                question: 'What does it leave out?',
                answer: 'The scores Garmin works out for you, such as VO2 max. Sleep stages too: a night goes from falling asleep to waking up, because the export only has the total of each stage and not its hours.',
            },
        ],
    },
];

export const viewerOf = (sourceId: string): Viewer | undefined =>
    VIEWERS.find((viewer) => viewer.id === sourceId);

/** The export a viewer opens. */
export function viewerSource(viewer: Viewer): CatalogSource {
    const source = CATALOG_SOURCES.find((candidate) => candidate.id === viewer.id);
    if (!source) throw new Error(`No export in the catalog for the viewer "${viewer.id}"`);
    return source;
}
