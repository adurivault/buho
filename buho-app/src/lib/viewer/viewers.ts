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

/**
 * One thing the export becomes: a module it fills, and what that looks like. An
 * export that fills a single module has two, one per half of its explorer.
 */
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
     * is this very export's, or has some of it, and one that builds in a few
     * seconds. A watch's heart rate is a million readings and takes ten, the
     * sample positions are a Google Timeline, and the sample steps come from a
     * Garmin watch, so Apple Health has none.
     */
    demo?: { label: string; module: ModuleId };
    questions: ViewerQuestion[];
}

/** The one answer every viewer gives in the same words. */
const UPLOADED: ViewerQuestion = {
    question: 'Is my data uploaded?',
    answer: 'No. The files are read in your browser and go nowhere. Close the tab and they are gone from Buho.',
    link: { href: 'faq', hash: 'verify', label: 'How to check' },
};

export const VIEWERS: Viewer[] = [
    {
        id: 'google-timeline',
        title: 'Google Timeline viewer',
        seoTitle: 'Google Timeline viewer: open Timeline.json on a map — Buho',
        description:
            'Open the Timeline.json your phone exports and see years of places and trips on one map. Android and iPhone, free, no account, and nothing is uploaded.',
        lede: 'Drop the file your phone exported and see everywhere it recorded you: every stay and every trip, on one map and hour by hour. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Timeline export here',
            pickTitle: 'Pick your Timeline export',
            hint: 'Timeline.json from Android, location-history.json from an iPhone.',
        },
        parts: [
            {
                module: 'positions',
                title: 'Every trip on one map',
                body: 'All the days at once, on the same map. Zoom in on a town and the other charts keep only what happened there: which years, at what hours, on foot or by car.',
                shot: MODULE_SHOTS.positions.side,
                alt: 'A city map with several years of trips drawn over it',
                caption: 'Four years of an invented Timeline.',
            },
            {
                module: 'positions',
                title: 'Every day, hour by hour',
                body: 'The same trips by date and time of day. A commute draws two bands, a holiday a full column. Pull the ends of the bar charts to keep one summer or only the evenings, and the map follows.',
                shot: MODULE_SHOTS.positions.main,
                alt: 'Every trip of four years, placed by date and time of day, with totals per hour and per month',
                caption: 'The same invented Timeline.',
            },
        ],
        demo: { label: 'Try it with a sample Timeline', module: 'positions' },
        questions: [
            {
                question: 'Where do I get the file?',
                answer: 'From your phone, in a minute. Timeline is kept there now, and Google Takeout no longer has it.',
                link: { href: 'sources/google-timeline', label: 'How to export it' },
            },
            {
                question: 'Android or iPhone?',
                answer: 'Both. The two phones write the same history in two different ways, and Buho reads either one.',
            },
            {
                question: 'Can I open an old Takeout file?',
                answer: 'No. Records.json and the monthly files Takeout used to give are built differently, and Buho does not read them.',
            },
            {
                question: 'Why does it start so recently?',
                answer: 'Timeline starts the day you turn it on, and a new one deletes what is older than three months unless you change its settings. The file only has what the phone kept.',
            },
            {
                question: 'Does it name the places?',
                answer: 'Countries, regions and towns, yes, worked out in your browser. Shops and restaurants, no: the file only has a code for each, and turning it into a name would mean asking Google.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'spotify',
        title: 'Spotify history viewer',
        seoTitle: 'Spotify streaming history viewer: open the .zip — Buho',
        description:
            'Open your Spotify extended streaming history and see every play since your first, by artist, hour and year. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .zip Spotify sent you and see every play since your first one: what, when, for how long and on which device. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Spotify export here',
            pickTitle: 'Pick your Spotify export',
            hint: 'The .zip as it arrives, the unzipped folder, or loose .json files.',
        },
        parts: [
            {
                module: 'listening',
                title: 'Every play since the first',
                body: 'Each play is a dot, by date and time of day, so ten years fit in one picture. Colour them by device or country, or search a song to see each time you played it.',
                shot: MODULE_SHOTS.listening.main,
                alt: 'Ten years of plays, each placed by date and time of day, with totals per hour and per month',
                caption: 'Ten years of an invented listener.',
            },
            {
                module: 'listening',
                title: 'Artists, albums and tracks',
                body: 'Every artist is a tile, as big as the time you gave it, or the number of plays. Click one for its albums, then their tracks. It follows the dates and hours you keep, so one summer has its own.',
                shot: MODULE_SHOTS.listening.side,
                alt: 'Artists as tiles sized by listening time, the most played one the largest',
                caption: 'The same invented listener, with real artists.',
            },
        ],
        demo: { label: 'Try it with a sample history', module: 'listening' },
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Spotify’s privacy page. Ask for the extended streaming history. The email usually takes about a day.',
                link: { href: 'sources/spotify', label: 'How to request it' },
            },
            {
                question: 'Does the account data work?',
                answer: 'No. That one only covers the last year, with no album or device. Buho needs the extended streaming history, a separate box on the same page.',
            },
            {
                question: 'Do I have to log in to Spotify?',
                answer: 'No. Buho reads the file and never asks Spotify for anything. To hear a track again, Ctrl+click it (⌘ on a Mac) and it opens there.',
            },
            {
                question: 'Are podcasts in it?',
                answer: 'Yes, by show and episode. You can look at them alone or leave them out.',
            },
            {
                question: 'Can I see where I was listening?',
                answer: 'The export only has the country and an IP address. Drop a Google Timeline as well, and each play goes on the map where you were.',
                link: { href: 'spotify-mapped', label: 'Spotify Mapped' },
            },
            UPLOADED,
        ],
    },
    {
        id: 'whatsapp',
        title: 'WhatsApp chat viewer',
        seoTitle: 'WhatsApp chat viewer: open an exported .txt or .zip — Buho',
        description:
            'Open a WhatsApp chat export, .txt or .zip, to read it, search it and see who wrote when. Free, no account, and nothing is uploaded.',
        lede: 'Drop a chat exported from WhatsApp to read it, search it, and see who wrote what and when. One chat or thirty at once. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your WhatsApp chats here',
            pickTitle: 'Pick your WhatsApp chats',
            hint: 'The .txt or the .zip your phone made, one per chat.',
        },
        parts: [
            {
                module: 'messages',
                title: 'The chats, to read and search',
                body: 'Each chat is a line, from its first message to its last. Click one to read it in bubbles, as on the phone. Search a word and it looks through all of them; click a result to open the chat there.',
                shot: MODULE_SHOTS.messages.side,
                alt: 'A list of conversations, each with a timeline, its number of messages and the share you wrote',
                caption: 'Invented people, some of them on Messenger and Instagram.',
            },
            {
                module: 'messages',
                title: 'Every message by date and hour',
                body: 'Each message is a dot. Colour them by who wrote or by length, keep one person, one year or only the nights, and see which messages are left.',
                shot: MODULE_SHOTS.messages.main,
                alt: 'Seven years of messages, each placed by date and time of day, with totals per hour and per month',
                caption: 'The same invented people.',
            },
        ],
        demo: { label: 'Try it with sample chats', module: 'messages' },
        questions: [
            {
                question: 'How do I export a chat?',
                answer: 'From WhatsApp on your phone, with Export chat, one conversation at a time. It takes a few seconds.',
                link: { href: 'sources/whatsapp', label: 'Step by step' },
            },
            {
                question: 'Does it show the photos?',
                answer: 'No. A photo or a voice message keeps its place in the chat, without the picture or the sound. So export without media: the file is much smaller and Buho shows the same.',
            },
            {
                question: 'Can it open a WhatsApp backup?',
                answer: 'No. A msgstore or .crypt15 file is encrypted, and only WhatsApp opens it. Buho reads the chats you export.',
            },
            {
                question: 'Does my phone’s language matter?',
                answer: 'Only for how it writes the date. Day or month first both work, with a 24-hour clock or AM and PM. A date that starts with the year is not read yet.',
            },
            {
                question: 'Can I read them on my phone?',
                answer: 'It is made for a bigger screen. Send the file to your computer, by email or AirDrop, and open it there.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'apple-health',
        title: 'Apple Health data viewer',
        seoTitle: 'Apple Health viewer: open export.zip or export.xml — Buho',
        description:
            'Open the export.zip from the iPhone’s Health app and see years of steps, heart rate and sleep as charts. Free, no account, and nothing is uploaded.',
        lede: 'Drop the .zip from the Health app and see what your iPhone and your Apple Watch recorded over the years: steps, heart rate and sleep. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Health export here',
            pickTitle: 'Pick your Health export',
            hint: 'The export.zip as it arrives, or the export.xml inside.',
        },
        parts: [
            {
                module: 'steps',
                title: 'Steps, and how you walk',
                body: 'The iPhone notes your steps every few minutes, not only a daily total, so you can see at what time you walk. It also measures how fast you go and how long your steps are, and you can filter by both.',
                shot: MODULE_SHOTS.steps.main,
                alt: 'Every walk of four years, placed by date and time of day, with totals per hour and per month',
                caption: 'Four years of an invented watch, a Garmin.',
            },
            {
                module: 'health',
                title: 'Heart rate, breathing and sleep',
                body: 'Each day is a column and each five minutes a row, so years fit in one picture. Switch from heart rate to breathing, heart rate variability, or sleep with its stages.',
                shot: MODULE_SHOTS.health.main,
                alt: 'Four years of heart rate as a grid, one column per day, from blue at night to red during exercise',
                caption: 'The same invented watch.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'In the Health app on your iPhone: tap your picture, then Export All Health Data. It takes a minute or two.',
                link: { href: 'sources/apple-health', label: 'Step by step' },
            },
            {
                question: 'Do I have to unzip it?',
                answer: 'No. The export.xml inside is often several hundred megabytes, too big for most editors. Buho reads it a piece at a time, so give it a moment.',
            },
            {
                question: 'Do I need an Apple Watch?',
                answer: 'Not for steps, which the iPhone counts by itself. Heart rate and breathing come from the watch, and sleep from whichever app recorded it.',
            },
            {
                question: 'What about my other apps?',
                answer: 'Steps and heart rate are only read from Apple’s own devices. Garmin or Strava leave copies in Health, which would count twice, so drop their own exports instead.',
                link: { href: 'sources', label: 'What Buho reads' },
            },
            {
                question: 'What does it leave out?',
                answer: 'Most of what else is in there: workouts, weight, blood pressure, calories, medical records.',
            },
            UPLOADED,
        ],
    },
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
            UPLOADED,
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
