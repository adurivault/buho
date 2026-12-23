import type { Path } from '$app/types';
import type { ModuleId } from '#lib/data/modules.ts';
import { CATALOG_SOURCES, type CatalogSource } from '#lib/data/sources/catalog.ts';
import { MODULE_SHOTS, SLEEP_SHOT, type Shot } from '#lib/shots.ts';

/**
 * The viewer pages: one per export, for whoever already has the file and is
 * looking for something to open it with.
 *
 * An export has three pages, each answering another question. `/sources/<id>`
 * is how to get it, its guides are what is in it, and `/viewer/<id>` is where
 * to open it and what comes up. A viewer states that in words of its own and
 * links to the other two, rather than repeating them.
 *
 * Every export of the catalog has one, in the order of their datasets. Adding a
 * viewer is adding an entry here: the route, the sitemap and the links from the
 * sources' pages all follow from this list.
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
     * Garmin watch, so Apple Health, Fitbit and Oura have none.
     */
    demo?: { label: string; module: ModuleId };
    questions: ViewerQuestion[];
}

/** The explorers' captures, each with the module it is of and what it shows. */
type Picture = Pick<ViewerPart, 'module' | 'shot' | 'alt'>;

const PLAYS: Picture = {
    module: 'listening',
    shot: MODULE_SHOTS.listening.main,
    alt: 'Ten years of plays, each placed by date and time of day, with totals per hour and per month',
};

const ARTISTS: Picture = {
    module: 'listening',
    shot: MODULE_SHOTS.listening.side,
    alt: 'Artists as tiles sized by listening time, the most played one the largest',
};

const VIEWINGS: Picture = {
    module: 'watching',
    shot: MODULE_SHOTS.watching.main,
    alt: 'Four years of episodes and films, each placed by date and time of day, one colour per profile',
};

const SERIES: Picture = {
    module: 'watching',
    shot: MODULE_SHOTS.watching.side,
    alt: 'Series as tiles sized by the time spent on them, cut into their seasons',
};

const DAYS: Picture = {
    module: 'positions',
    shot: MODULE_SHOTS.positions.main,
    alt: 'Every trip of four years, placed by date and time of day, with totals per hour and per month',
};

const MAP: Picture = {
    module: 'positions',
    shot: MODULE_SHOTS.positions.side,
    alt: 'A city map with several years of trips drawn over it',
};

const MESSAGES: Picture = {
    module: 'messages',
    shot: MODULE_SHOTS.messages.main,
    alt: 'Seven years of messages, each placed by date and time of day, with totals per hour and per month',
};

const CHATS: Picture = {
    module: 'messages',
    shot: MODULE_SHOTS.messages.side,
    alt: 'A list of conversations, each with a timeline, its number of messages and the share you wrote',
};

const ENTRIES: Picture = {
    module: 'activity',
    shot: MODULE_SHOTS.activity.main,
    alt: 'Four years of Google activity, each entry placed by date and time of day, searches in blue and YouTube in orange',
};

const CHANNELS: Picture = {
    module: 'activity',
    shot: MODULE_SHOTS.activity.side,
    alt: 'YouTube channels as tiles, sized by the number of videos watched',
};

const WALKS: Picture = {
    module: 'steps',
    shot: MODULE_SHOTS.steps.main,
    alt: 'Every walk of four years, placed by date and time of day, with totals per hour and per month',
};

const HEARTBEATS: Picture = {
    module: 'health',
    shot: MODULE_SHOTS.health.main,
    alt: 'Four years of heart rate as a grid, one column per day, from blue at night to red during exercise',
};

const NIGHTS: Picture = {
    module: 'health',
    shot: SLEEP_SHOT,
    alt: 'Four years of nights as a grid, one column per day, coloured by sleep stage',
};

const PHOTOS: Picture = {
    module: 'photos',
    shot: MODULE_SHOTS.photos.main,
    alt: 'Four years of photos, each placed by date and time of day, with totals per hour and per month',
};

const FACES: Picture = {
    module: 'photos',
    shot: MODULE_SHOTS.photos.side,
    alt: 'Faces as dots gathered in groups, one colour per person, with one face enlarged',
};

/** The one answer every viewer gives in the same words. */
const UPLOADED: ViewerQuestion = {
    question: 'Is my data uploaded?',
    answer: 'No. The files are read in your browser and go nowhere. Close the tab and they are gone from Buho.',
    link: { href: 'faq', hash: 'verify', label: 'How to check' },
};

export const VIEWERS: Viewer[] = [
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
                ...PLAYS,
                title: 'Every play since the first',
                body: 'Each play is a dot, by date and time of day, so ten years fit in one picture. Colour them by device or country, or search a song to see each time you played it.',
                caption: 'Ten years of an invented listener.',
            },
            {
                ...ARTISTS,
                title: 'Artists, albums and tracks',
                body: 'Every artist is a tile, as big as the time you gave it, or the number of plays. Click one for its albums, then their tracks. It follows the dates and hours you keep, so one summer has its own.',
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
        id: 'apple-music',
        title: 'Apple Music history viewer',
        seoTitle: 'Apple Music play history viewer: open the .zip — Buho',
        description:
            'Open the .zip of your Apple Music data and see every play since the first, by artist, hour and year. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .zip Apple sent you and see every song you played on Apple Music: what, when, for how long and on which device. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Apple export here',
            pickTitle: 'Pick your Apple export',
            hint: 'The .zip of Apple Media Services information, as it arrives, or the unzipped folder.',
        },
        parts: [
            {
                ...PLAYS,
                title: 'Every play since the first',
                body: 'Each play is a dot, by date and time of day, so the whole history fits in one picture. Colour them by device or country, or search a song to see each time you played it.',
                caption: 'Ten years of an invented listener, on Spotify.',
            },
            {
                ...ARTISTS,
                title: 'Artists, albums and tracks',
                body: 'Every artist is a tile, as big as the time you gave it, or the number of plays. Click one for its albums, then their tracks. It follows the dates and hours you keep, so one summer has its own.',
                caption: 'The same invented listener, with real artists.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Apple’s privacy page. Tick Apple Media Services information and nothing else. The email takes up to a week.',
                link: { href: 'sources/apple-music', label: 'How to request it' },
            },
            {
                question: 'Do I have to unzip it?',
                answer: 'No. The .zip has another one inside, and Buho opens both.',
            },
            {
                question: 'Can I drop the list of plays alone?',
                answer: 'You can, but most songs would have no artist: Apple leaves that column empty. Buho finds them in the other music files, so drop the whole .zip.',
            },
            {
                question: 'Is a paused song counted twice?',
                answer: 'No. Apple writes a new line after each pause. Buho puts them back together, so it is one play, and not a skip.',
            },
            {
                question: 'What does it leave out?',
                answer: 'Music videos, and everything in the export that is not music: purchases, apps, subscriptions. Those files are not opened.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'deezer',
        title: 'Deezer history viewer',
        seoTitle: 'Deezer listening history viewer: open the .xlsx — Buho',
        description:
            'Open the .xlsx Deezer sends with your personal data and see your listening history by artist, hour and year. Free, no login, and nothing is uploaded.',
        lede: 'Drop the workbook Deezer sent you and see your listening history as charts instead of rows: what, when, for how long and on which device. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Deezer export here',
            pickTitle: 'Pick your Deezer export',
            hint: 'The .xlsx workbook, as it arrives.',
        },
        parts: [
            {
                ...PLAYS,
                title: 'Every play by date and hour',
                body: 'Each play is a dot, by date and time of day, so the whole history fits in one picture. Colour them by device or by weekday, or search a song to see each time you played it.',
                caption: 'Ten years of an invented listener, on Spotify.',
            },
            {
                ...ARTISTS,
                title: 'Artists, albums and tracks',
                body: 'Every artist is a tile, as big as the time you gave it, or the number of plays. Click one for its albums, then their tracks. It follows the dates and hours you keep, so one summer has its own.',
                caption: 'The same invented listener, with real artists.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From your Deezer account, by asking for your personal data. The email usually takes a few days.',
                link: { href: 'sources/deezer', label: 'How to request it' },
            },
            {
                question: 'Why are whole years missing?',
                answer: 'Deezer’s history is partial. Expect a few thousand plays, with gaps. Buho shows what is in the file and cannot fill them.',
            },
            {
                question: 'What are the other sheets?',
                answer: 'Favourites, playlists and settings. Buho only reads the listening history, one row per play.',
            },
            {
                question: 'Do I have to log in to Deezer?',
                answer: 'No. Buho reads the file and never asks Deezer for anything.',
            },
            {
                question: 'Can I add Spotify or Last.fm?',
                answer: 'Yes, they go in the same charts. A song that Deezer also sent to Last.fm counts once.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'lastfm',
        title: 'Last.fm scrobbles viewer',
        seoTitle: 'Last.fm scrobbles viewer: open the exported .json — Buho',
        description:
            'Open your exported Last.fm scrobbles, as JSON, and see every one since the first by artist, hour and year. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .json of your scrobbles and see every track you played since the first, whatever player it came from. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your scrobbles here',
            pickTitle: 'Pick your scrobbles',
            hint: 'The .json file from the export tool, or several of them.',
        },
        parts: [
            {
                ...PLAYS,
                title: 'Every scrobble since the first',
                body: 'Each scrobble is a dot, by date and time of day, so fifteen years fit in one picture. Search a song to see each time you played it, or keep only the nights.',
                caption: 'Ten years of an invented listener, on Spotify.',
            },
            {
                ...ARTISTS,
                title: 'Artists, albums and tracks',
                body: 'Every artist is a tile, as big as the number of times you played it. Click one for its albums, then their tracks. It follows the dates and hours you keep, so any year has its own chart.',
                caption:
                    'The same invented listener, by listening time, which Last.fm does not record.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the file?',
                answer: 'Last.fm has no export of its own. A community tool downloads your scrobbles from your username alone, and saves them as JSON.',
                link: { href: 'sources/lastfm', label: 'How to export them' },
            },
            {
                question: 'Can I open a CSV?',
                answer: 'No. The same tool also writes CSV and XML, but Buho only reads its JSON.',
            },
            {
                question: 'Why not just ask for my username?',
                answer: 'Because Buho would have to go and ask Last.fm. It only reads the files you give it, and sends nothing to anyone.',
            },
            {
                question: 'How long did I listen?',
                answer: 'The file does not say. A scrobble has the track and the time, not the length, so Buho counts plays.',
            },
            {
                question: 'Can I add my Spotify history?',
                answer: 'Yes. A song Spotify sent to Last.fm counts once, and Spotify’s version is the one kept, since it has the length.',
                link: { href: 'viewer/spotify', label: 'Spotify history viewer' },
            },
            UPLOADED,
        ],
    },
    {
        id: 'netflix',
        title: 'Netflix history viewer',
        seoTitle: 'Netflix viewing history viewer: open the .zip — Buho',
        description:
            'Open the .zip of your Netflix data and see every episode and film, by series, hour and year, for each profile. Free, no login, nothing uploaded.',
        lede: 'Drop the .zip Netflix sent you and see every episode and film played on the account: what, when, for how long, on which device and by which profile. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Netflix export here',
            pickTitle: 'Pick your Netflix export',
            hint: 'The .zip as it arrives, the unzipped folder, or ViewingActivity.csv alone.',
        },
        parts: [
            {
                ...VIEWINGS,
                title: 'Every episode and film',
                body: 'Each one is a dot, by date and time of day, so years of evenings fit in one picture. Colour them by profile, by device or by kind, or search a series to see when you watched it.',
                caption: 'Four years of an invented account, with two profiles.',
            },
            {
                ...SERIES,
                title: 'Series, season by season',
                body: 'Every series and film is a tile, as big as the time it took. Click a series for its seasons, then their episodes. It follows the dates and hours you keep, so one winter has its own.',
                caption: 'The same invented account, with invented titles.',
            },
        ],
        demo: { label: 'Try it with a sample account', module: 'watching' },
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From your Netflix account, signed in as its owner. The email usually takes a few days, and up to 30.',
                link: { href: 'sources/netflix', label: 'How to request it' },
            },
            {
                question: 'Does NetflixViewingHistory.csv work?',
                answer: 'No. That is the short list a profile’s own page offers, with titles and dates only. Buho needs the times and the lengths, which are in the whole export.',
            },
            {
                question: 'What if I share the account?',
                answer: 'The export has every profile, and they all count at first. Under Add more, at the top of the Watching pages, you pick the ones to keep.',
            },
            {
                question: 'Are trailers counted?',
                answer: 'No. The export lists the trailers and the clips that play by themselves behind the menu. Buho leaves them out.',
            },
            {
                question: 'In which time zone are the hours?',
                answer: 'Your computer’s. Netflix writes its times in UTC, so what you watched on a trip far away is at the hour it was at home.',
            },
            {
                question: 'Can I add Prime Video or Apple TV?',
                answer: 'Yes. They go in the same charts, and you can colour them by service.',
                link: { href: 'viewer/prime-video', label: 'Prime Video history viewer' },
            },
            UPLOADED,
        ],
    },
    {
        id: 'prime-video',
        title: 'Prime Video history viewer',
        seoTitle: 'Prime Video history viewer: open Viewing History.csv — Buho',
        description:
            'Open the Prime Video data Amazon sends and see every episode and film, by series, hour and year. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .zip Amazon sent you and see every episode and film you played on Prime Video: what, when, for how long and on which device. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Prime Video export here',
            pickTitle: 'Pick your Prime Video export',
            hint: 'The .zip as it arrives, the unzipped folder, or Viewing History.csv alone.',
        },
        parts: [
            {
                ...VIEWINGS,
                title: 'Every episode and film',
                body: 'Each one is a dot, by date and time of day, so years of evenings fit in one picture. Colour them by device or by kind, or search a series to see when you watched it.',
                caption: 'Four years of an invented account, on Netflix.',
            },
            {
                ...SERIES,
                title: 'Series, season by season',
                body: 'Every series and film is a tile, as big as the time it took. Click a series for its seasons, then their episodes. It follows the dates and hours you keep, so one winter has its own.',
                caption: 'The same invented account, with invented titles.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Amazon’s data request page. Pick Prime Video in the list. It usually takes a few days, and up to 30.',
                link: { href: 'sources/prime-video', label: 'How to request it' },
            },
            {
                question: 'What about Watch Events.csv?',
                answer: 'It adds up all the times you watched a title in one row, with the last date only. Buho reads Viewing History.csv, beside it, which has each time.',
            },
            {
                question: 'Are trailers counted?',
                answer: 'No. The file has a row for each, and Buho leaves them out.',
            },
            {
                question: 'Why is an episode listed as a film?',
                answer: 'Amazon writes the episode, the series and the season in one title, and sometimes forgets the season. Buho then goes by the other episodes of the series. With none, nothing tells it from a film.',
            },
            {
                question: 'Can I leave out what the children watched?',
                answer: 'Yes. The file has no names, but it says whether a profile is a child’s. Under Add more, at the top of the Watching pages, you pick the kinds to keep.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'apple-tv',
        title: 'Apple TV history viewer',
        seoTitle: 'Apple TV viewing history viewer: open the .zip — Buho',
        description:
            'Open the .zip of your Apple data and see every episode and film you watched on Apple TV, by series, hour and year. Free, no login, nothing uploaded.',
        lede: 'Drop the .zip Apple sent you and see every episode and film you watched on Apple TV: what, when, for how long and on which device. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Apple export here',
            pickTitle: 'Pick your Apple export',
            hint: 'The .zip of Apple Media Services information, as it arrives, the unzipped folder, or Video Play Activity.csv alone.',
        },
        parts: [
            {
                ...VIEWINGS,
                title: 'Every episode and film',
                body: 'Each one is a dot, by date and time of day, so years of evenings fit in one picture. Colour them by device or by kind, or search a series to see when you watched it.',
                caption: 'Four years of an invented account, on Netflix.',
            },
            {
                ...SERIES,
                title: 'Series, season by season',
                body: 'Every series and film is a tile, as big as the time it took. Click a series for its seasons, then their episodes. It follows the dates and hours you keep, so one winter has its own.',
                caption: 'The same invented account, with invented titles.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Apple’s privacy page. Tick Apple Media Services information and nothing else. The email takes up to a week.',
                link: { href: 'sources/apple-tv', label: 'How to request it' },
            },
            {
                question: 'Is it the same export as Apple Music?',
                answer: 'Yes. Drop the .zip once: the songs go to the Listening pages, the films and series to the Watching ones.',
                link: { href: 'viewer/apple-music', label: 'Apple Music history viewer' },
            },
            {
                question: 'What about the other apps in the TV app?',
                answer: 'They are not in it. Apple only has where you left each of their titles, with no length. Netflix and Prime Video have exports of their own, which go in the same charts.',
                link: { href: 'viewer/netflix', label: 'Netflix history viewer' },
            },
            {
                question: 'Is a paused film counted twice?',
                answer: 'Not if you went on within 15 minutes. Apple writes a new line after each pause, and Buho puts them back together.',
            },
            {
                question: 'Does it say who was watching?',
                answer: 'No. The file is about one Apple account and has no profiles.',
            },
            UPLOADED,
        ],
    },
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
                ...MAP,
                title: 'Every trip on one map',
                body: 'All the days at once, on the same map. Zoom in on a town and the other charts keep only what happened there: which years, at what hours, on foot or by car.',
                caption: 'Four years of an invented Timeline.',
            },
            {
                ...DAYS,
                title: 'Every day, hour by hour',
                body: 'The same trips by date and time of day. A commute draws two bands, a holiday a full column. Pull the ends of the bar charts to keep one summer or only the evenings, and the map follows.',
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
        id: 'strava',
        title: 'Strava archive viewer',
        seoTitle: 'Strava archive viewer: every GPX and FIT on one map — Buho',
        description:
            'Open the .zip of your Strava archive and see every run, ride and hike on one map, .gpx, .fit and .tcx alike. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .zip Strava sent you and see every run, ride and hike you recorded, all on one map. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Strava archive here',
            pickTitle: 'Pick your Strava archive',
            hint: 'The .zip as it arrives, or loose .gpx, .fit and .tcx files.',
        },
        parts: [
            {
                ...MAP,
                title: 'Every activity on one map',
                body: 'All of them at once, on the same map. Zoom in on a forest or a town and the other charts keep only what you recorded there. Filter by sport, speed or year.',
                caption: 'The same map, with an invented Google Timeline.',
            },
            {
                ...DAYS,
                title: 'Every activity by date and hour',
                body: 'The same tracks by date and time of day: the morning runs, the Sunday rides, the winters with nothing. Pull the ends of the bar charts to keep one season or one hour, and the map follows.',
                caption: 'The same invented Timeline, which records all day.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the archive?',
                answer: 'From your Strava account, with Request Your Archive. The email usually arrives within a few minutes.',
                link: { href: 'sources/strava', label: 'How to request it' },
            },
            {
                question: 'Do I have to unzip it?',
                answer: 'No. Strava also compresses most of the files inside one by one, as .fit.gz or .gpx.gz. Buho opens those too.',
            },
            {
                question: 'Can I open a single GPX file?',
                answer: 'Yes, one or several, from Strava or elsewhere. Each point needs its time, so a route you planned but never recorded shows nothing.',
            },
            {
                question: 'I also use a Garmin watch. Will it count twice?',
                answer: 'No. Drop both exports: where they recorded the same activity, Buho counts it once.',
                link: { href: 'viewer/garmin', label: 'Garmin data viewer' },
            },
            {
                question: 'What does it leave out?',
                answer: 'Titles, photos, kudos, segments and followers. Indoor sessions too, since they have no position.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'arc',
        title: 'Arc Timeline viewer',
        seoTitle: 'Arc Timeline viewer: open your .json.gz export — Buho',
        description:
            'Open the .json.gz files Arc Timeline exports and see years of visits and trips on one map, on your computer. Free, no account, and nothing is uploaded.',
        lede: 'Drop the files Arc exported and see all of your timeline at once, every visit and every trip, on a bigger screen than the phone’s. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Arc export here',
            pickTitle: 'Pick your Arc export',
            hint: 'The whole folder, or the .json.gz files, one per month or per day.',
        },
        parts: [
            {
                ...MAP,
                title: 'Every trip on one map',
                body: 'All the months at once, on the same map. Zoom in on a town and the other charts keep only what happened there, on foot, by bike, by train or by car.',
                caption: 'The same map, with an invented Google Timeline.',
            },
            {
                ...DAYS,
                title: 'Every day, hour by hour',
                body: 'Visits and trips by date and time of day. A commute draws two bands, a holiday a full column. Pull the ends of the bar charts to keep one summer or only the evenings, and the map follows.',
                caption: 'The same invented Timeline.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the files?',
                answer: 'From the app’s settings, under exports. Arc writes them to iCloud Drive, one per month or per day.',
                link: { href: 'sources/arc', label: 'How to export them' },
            },
            {
                question: 'JSON or GPX?',
                answer: 'JSON. It has the visits as well as the trips, and how you travelled.',
            },
            {
                question: 'Do I have to unzip the .gz files?',
                answer: 'No. If your Mac already did, the .json files work too. A day that is in both a daily and a monthly file counts once.',
            },
            {
                question: 'Does it keep the names of my places?',
                answer: 'Not yet. Buho works out the country, region and town by itself, in your browser, but does not read the names you gave in Arc.',
            },
            {
                question: 'Does it draw every point?',
                answer: 'No. Arc takes one every second or two, millions over a few years. Buho keeps about one every thirty seconds, more when you go fast, and the route looks the same.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'dawarich',
        title: 'Dawarich export viewer',
        seoTitle: 'Dawarich export viewer: open the .zip or GeoJSON — Buho',
        description:
            'Open a Dawarich export, the whole account as .zip or one period as GeoJSON, and see it on one map. Free, no server, and nothing is uploaded.',
        lede: 'Drop a Dawarich export and look at your location history without the server: every trip and every stay, on one map and hour by hour. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Dawarich export here',
            pickTitle: 'Pick your Dawarich export',
            hint: 'The .zip of your account, or the GeoJSON of a period.',
        },
        parts: [
            {
                ...MAP,
                title: 'All of it on one map',
                body: 'Every position of the export, on the same map. Zoom in on a town and the other charts keep only what happened there: which years, at what hours, how fast.',
                caption: 'The same map, with an invented Google Timeline.',
            },
            {
                ...DAYS,
                title: 'Trips and stays, hour by hour',
                body: 'Dawarich exports bare positions. Buho works out from the gaps between them when you stayed somewhere and when you moved, then places both by date and time of day.',
                caption: 'The same invented Timeline.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'In your account settings, with Export my data. The file is ready after a few minutes.',
                link: { href: 'sources/dawarich', label: 'How to export it' },
            },
            {
                question: 'GeoJSON or GPX?',
                answer: 'GeoJSON, if you export a single period. Buho does not read Dawarich’s GPX: it no longer says where each point came from.',
            },
            {
                question: 'I imported a Google Timeline into it. Is it there?',
                answer: 'With the .zip, yes, if it came from your phone: the archive still has the file you imported, and Buho reads that one. An older Takeout file, such as Records.json, is not read.',
            },
            {
                question: 'Does it use Dawarich’s visits and trips?',
                answer: 'No, nor its statistics. The visits are suggestions, so Buho starts from the positions.',
            },
            {
                question: 'Are the hours right when I travel?',
                answer: 'Nearly. The export only has universal time. At home Buho uses your computer’s clock; far from it, it goes by the longitude, and can be an hour or so off.',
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
                ...CHATS,
                title: 'The chats, to read and search',
                body: 'Each chat is a line, from its first message to its last. Click one to read it in bubbles, as on the phone. Search a word and it looks through all of them; click a result to open the chat there.',
                caption: 'Invented people, some of them on Messenger and Instagram.',
            },
            {
                ...MESSAGES,
                title: 'Every message by date and hour',
                body: 'Each message is a dot. Colour them by who wrote or by length, keep one person, one year or only the nights, and see which messages are left.',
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
                answer: 'Only for how it writes the date. Day, month or year first all work, with a 24-hour clock or AM and PM. A time written with a dot, as in 14.32, is not read yet.',
            },
            {
                question: 'Can I read them on my phone?',
                answer: 'It is made for a bigger screen. Send the file to your computer, by email or AirDrop, and open it there.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'messenger',
        title: 'Messenger chat viewer',
        seoTitle: 'Messenger chat viewer: open the JSON export — Buho',
        description:
            'Open your Facebook Messenger export, encrypted chats included, to read it, search it and see who wrote when. Free, no account, and nothing is uploaded.',
        lede: 'Drop the .zip files Meta sent you to read your Messenger chats, search them, and see who wrote what and when. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Messenger exports here',
            pickTitle: 'Pick your Messenger exports',
            hint: 'Every .zip Meta sent you, or the unzipped folders. In JSON, not HTML.',
        },
        parts: [
            {
                ...CHATS,
                title: 'The chats, to read and search',
                body: 'Each chat is a line, from its first message to its last. Click one to read it in bubbles, with its reactions. Search a word and it looks through all of them; click a result to open the chat there.',
                caption: 'Invented people, some of them on Instagram and WhatsApp.',
            },
            {
                ...MESSAGES,
                title: 'Every message by date and hour',
                body: 'Each message is a dot. Colour them by who wrote or by length, keep one person, one year or only the nights, and see which messages are left.',
                caption: 'The same invented people.',
            },
        ],
        demo: { label: 'Try it with sample chats', module: 'messages' },
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Meta, in two downloads: one for the encrypted chats, one for the older chats and the groups. Both usually arrive within a few hours.',
                link: { href: 'sources/messenger', label: 'How to request them' },
            },
            {
                question: 'Why do my chats stop in 2023 or 2024?',
                answer: 'That is when Meta encrypted them. What came after is in the second download, which asks for your Messenger PIN. Drop both, and each chat is whole again.',
            },
            {
                question: 'Can it open the HTML version?',
                answer: 'No, only JSON. The format is one of the settings of the request, so ask Meta again if yours came as web pages.',
            },
            {
                question: 'Why are the accents and emoji broken in the files?',
                answer: 'Meta encodes them wrongly in its JSON, so “café” reads “cafÃ©” in a text editor. Buho puts them right.',
            },
            {
                question: 'Does it show the photos?',
                answer: 'No. A photo or a voice message keeps its place in the chat, without the picture or the sound. So ask for low media quality: the download is smaller and Buho shows the same.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'instagram',
        title: 'Instagram messages viewer',
        seoTitle: 'Instagram DM viewer: open your messages export — Buho',
        description:
            'Open the messages of your Instagram export, in JSON, to read your DMs, search them and see who wrote when. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .zip Instagram sent you to read your direct messages, search them, and see who wrote what and when. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Instagram export here',
            pickTitle: 'Pick your Instagram export',
            hint: 'The .zip as it arrives, or the unzipped folder. In JSON, not HTML.',
        },
        parts: [
            {
                ...CHATS,
                title: 'Your DMs, to read and search',
                body: 'Each chat is a line, from its first message to its last. Click one to read it in bubbles, with its reactions. Search a word and it looks through all of them; click a result to open the chat there.',
                caption: 'Invented people, some of them on Messenger and WhatsApp.',
            },
            {
                ...MESSAGES,
                title: 'Every message by date and hour',
                body: 'Each message is a dot. Colour them by who wrote, or by type to see how many are a shared link. Keep one person, one year or only the nights, and see which messages are left.',
                caption: 'The same invented people.',
            },
        ],
        demo: { label: 'Try it with sample chats', module: 'messages' },
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Instagram’s Accounts Center, by ticking Messages. The email usually arrives within a few hours.',
                link: { href: 'sources/instagram', label: 'How to request it' },
            },
            {
                question: 'Can it open the HTML version?',
                answer: 'No, only JSON. The format is one of the settings of the request, so ask Instagram again if yours came as web pages.',
            },
            {
                question: 'What about likes, stories and followers?',
                answer: 'Buho leaves them out. It only reads the messages, so there is no need to tick anything else.',
            },
            {
                question: 'Can I open a single conversation?',
                answer: 'Yes, its message_1.json opens alone. But nothing in it says it comes from Instagram, so drop the whole .zip if you can.',
            },
            {
                question: 'Does it show the photos and the reels?',
                answer: 'No. A photo keeps its place in the chat without the picture, and a shared post or reel shows its link.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'telegram',
        title: 'Telegram chat viewer',
        seoTitle: 'Telegram export viewer: open result.json — Buho',
        description:
            'Open the result.json Telegram Desktop exports to read your chats, search them and see who wrote when. Free, no account, and nothing is uploaded.',
        lede: 'Drop the result.json from Telegram Desktop to read your chats, search them, and see who wrote what and when. The whole account or a single chat. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Telegram export here',
            pickTitle: 'Pick your Telegram export',
            hint: 'result.json, or the DataExport folder it is in.',
        },
        parts: [
            {
                ...CHATS,
                title: 'The chats, to read and search',
                body: 'Each chat is a line, from its first message to its last. Click one to read it in bubbles, with its reactions. Search a word and it looks through all of them; click a result to open the chat there.',
                caption: 'Invented people, on Messenger, Instagram and WhatsApp.',
            },
            {
                ...MESSAGES,
                title: 'Every message by date and hour',
                body: 'Each message is a dot. Colour them by who wrote or by length, keep one person, one year or only the nights, and see which messages are left.',
                caption: 'The same invented people.',
            },
        ],
        questions: [
            {
                question: 'How do I export my chats?',
                answer: 'From Telegram Desktop, on a computer, in the JSON format. The phone apps have no export.',
                link: { href: 'sources/telegram', label: 'Step by step' },
            },
            {
                question: 'Can it open the HTML version?',
                answer: 'No. Telegram Desktop offers HTML first, which any browser opens by itself. Buho needs the other choice, machine-readable JSON.',
            },
            {
                question: 'The file is too big for my editor. Will it open?',
                answer: 'It should. Telegram writes the whole account in a single file, and Buho reads it one message at a time.',
            },
            {
                question: 'Are the channels and bots in it?',
                answer: 'No, nor your saved messages. Buho keeps the chats between people: private ones and groups, including those you left.',
            },
            {
                question: 'Does it show the photos?',
                answer: 'No. A photo or a voice message keeps its place in the chat, without the picture or the sound. So untick the media when you export: it takes minutes instead of hours.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'imessage',
        title: 'iMessage viewer',
        seoTitle: 'iMessage viewer: open chat.db, read and search it — Buho',
        description:
            'Open chat.db, the Messages database of your Mac or iPhone backup, to read and search every iMessage and SMS. Free, no account, and nothing is uploaded.',
        lede: 'Drop a copy of chat.db, the file where your Mac keeps every iMessage and SMS, to read them, search them, and see who wrote what and when. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop chat.db here',
            pickTitle: 'Pick chat.db',
            hint: 'With chat.db-wal if it is there. An iPhone backup’s sms.db works too.',
        },
        parts: [
            {
                ...CHATS,
                title: 'The conversations, to read and search',
                body: 'Each conversation is a line, from its first message to its last, iMessage and SMS together. Click one to read it in bubbles, with its reactions. Search a word and it looks through all of them.',
                caption: 'Invented people, on Messenger, Instagram and WhatsApp.',
            },
            {
                ...MESSAGES,
                title: 'Every message by date and hour',
                body: 'Each message is a dot. Colour them by who wrote or by length, keep one person, one year or only the nights, and see which messages are left.',
                caption: 'The same invented people.',
            },
        ],
        questions: [
            {
                question: 'Where is chat.db?',
                answer: 'On your Mac, in the Messages folder of your Library, which the Finder hides.',
                link: { href: 'sources/imessage', label: 'How to copy it' },
            },
            {
                question: 'Why do I see numbers and not names?',
                answer: 'There are no names in the file. The Mac keeps your contacts elsewhere, so people appear as their phone number or email address.',
            },
            {
                question: 'What if I have no Mac?',
                answer: 'An iPhone backup made on a computer has the same database, under a long code instead of a name. The backup must not be encrypted.',
                link: { href: 'sources/imessage', label: 'Where to find it' },
            },
            {
                question: 'Why do the latest messages not show?',
                answer: 'They are in chat.db-wal until Messages moves them into chat.db. Copy both files and drop them together.',
            },
            {
                question: 'Does it show the photos?',
                answer: 'No. They are in another folder, not in the database. A photo keeps its place in the conversation, without the picture.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'google-activity',
        title: 'Google My Activity viewer',
        seoTitle: 'Google My Activity viewer: open your Takeout JSON — Buho',
        description:
            'Open the My Activity JSON of a Google Takeout and see years of searches, YouTube videos and Maps lookups. Free, no account, and nothing is uploaded.',
        lede: 'Drop your Google Takeout and see what you searched, watched and looked up over the years, YouTube, Search and Maps on one timeline. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Takeout here',
            pickTitle: 'Pick your Takeout',
            hint: 'Every .zip, the unzipped folder, or MyActivity.json alone. In JSON, not HTML.',
        },
        parts: [
            {
                ...ENTRIES,
                title: 'Every search and every video',
                body: 'Each entry is a dot, by date and time of day, in the colour of its service. Search a word to see each time you looked it up. Ctrl+click a dot (⌘ on a Mac) to open the video or the search again.',
                caption: 'Four years of an invented Google account.',
            },
            {
                ...CHANNELS,
                title: 'Channels, words and sites',
                body: 'Click YouTube for the channels you watch and their videos, Search for the words you look up and the sites you opened. It follows the dates and hours you keep, so the evenings have their own channels.',
                caption: 'The channels of the same invented account.',
            },
        ],
        demo: { label: 'Try it with a sample account', module: 'activity' },
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Google Takeout, by ticking My Activity alone. It takes from a few minutes to a few hours.',
                link: { href: 'sources/google-activity', label: 'How to request it' },
            },
            {
                question: 'Mine came as HTML. What now?',
                answer: 'Ask again: HTML is what Takeout gives unless you change it, and Buho only reads JSON. The choice is under Multiple formats, on the My Activity row.',
            },
            {
                question: 'Does it open the rest of a Takeout?',
                answer: 'You can drop all of it, but Buho only reads My Activity and the YouTube history. Mail, photos, Drive and the rest are left alone.',
            },
            {
                question: 'Does my account’s language matter?',
                answer: 'A little. In English, French, German, Spanish, Italian, Portuguese and Japanese, Buho tells a video you watched from one you liked. In another language it still finds your searches, but the videos keep Google’s own words.',
            },
            {
                question: 'Does it show where I was?',
                answer: 'Only that some searches carry a rough location. For the places you went to, Google has another export, from your phone.',
                link: { href: 'viewer/google-timeline', label: 'Google Timeline viewer' },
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
                ...WALKS,
                title: 'Steps, and how you walk',
                body: 'The iPhone notes your steps every few minutes, not only a daily total, so you can see at what time you walk. It also measures how fast you go and how long your steps are, and you can filter by both.',
                caption: 'Four years of an invented watch, a Garmin.',
            },
            {
                ...HEARTBEATS,
                title: 'Heart rate, breathing and sleep',
                body: 'Each day is a column and each five minutes a row, so years fit in one picture. Switch from heart rate to breathing, heart rate variability, or sleep with its stages.',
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
                ...HEARTBEATS,
                title: 'Heart rate, stress and sleep',
                body: 'The watch writes a reading every few minutes, day and night. Here each day is a column and each five minutes a row, so years of heart rate fit in one picture. Switch it to stress, breathing, heart rate variability or sleep, or zoom into a few weeks.',
                caption: 'Four years of an invented watch.',
            },
            {
                ...WALKS,
                title: 'Steps by the hour',
                body: 'The export has many small counts a day, not only a daily total. So you can see at what time you walk, how fast, and how many of your steps are running, then filter by hour, weekday or year.',
                caption: 'The same invented watch.',
            },
            {
                ...MAP,
                title: 'GPS tracks on one map',
                body: 'Every activity recorded outdoors, all on the same map, with a position every second or two. Filter by sport, speed, hour or year. Treadmill and pool sessions have no position, so they are not on it.',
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
    {
        id: 'fitbit',
        title: 'Fitbit data viewer',
        seoTitle: 'Fitbit data viewer: open the Google Takeout .zip — Buho',
        description:
            'Open your Fitbit data from Google Takeout and see years of heart rate, sleep and steps as charts. Free, no account, and nothing is uploaded.',
        lede: 'Drop the .zip from Google Takeout and see what your Fitbit recorded over the years: heart rate, sleep and steps. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Fitbit export here',
            pickTitle: 'Pick your Fitbit export',
            hint: 'The Takeout .zip as it arrives, all of them if there are several, or the unzipped folder.',
        },
        parts: [
            {
                ...HEARTBEATS,
                title: 'Heart rate and sleep',
                body: 'The tracker reads your pulse every few seconds, day and night. Here each day is a column and each five minutes a row, so years of it fit in one picture. Switch it to sleep with its stages, or to heart rate variability, or zoom into a few weeks.',
                caption: 'Four years of an invented watch, a Garmin.',
            },
            {
                ...WALKS,
                title: 'Steps by the minute',
                body: 'The export has the steps of every minute, not only a daily total. So you can see at what time you walk, then filter by hour, weekday or year.',
                caption: 'The same invented watch.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From Google Takeout, with the Google account your Fitbit uses. It takes from a few minutes to a few hours.',
                link: { href: 'sources/fitbit', label: 'How to request it' },
            },
            {
                question: 'Do I have to unzip it?',
                answer: 'No. There are thousands of small files inside, and Buho picks out the ones it reads.',
            },
            {
                question: 'Does it work with my tracker?',
                answer: 'What you see depends on what it records. One with no heart rate sensor only has steps, and an older one has the nights without their stages.',
            },
            {
                question: 'Why are my trips at the wrong hour?',
                answer: 'Fitbit writes the heart rate and the steps without saying where you were, so they are at the hour it was at home. The nights are on the clock of where you slept.',
            },
            {
                question: 'What does it leave out?',
                answer: 'Weight, exercises, oxygen, temperature, and the scores Fitbit works out for you.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'oura',
        title: 'Oura data viewer',
        seoTitle: 'Oura ring data viewer: open the full export .zip — Buho',
        description:
            'Open the .zip of your Oura data and see years of nights stage by stage, heart rate and its variability. Free, no login, and nothing is uploaded.',
        lede: 'Drop the .zip from your Oura account and see what the ring recorded over the years: your nights, your heart rate and its variability. It opens in your browser, with no login and nothing to install.',
        drop: {
            title: 'Drop your Oura export here',
            pickTitle: 'Pick your Oura export',
            hint: 'The .zip as it arrives, or sleepmodel.csv and heartrate.csv.',
        },
        parts: [
            {
                ...NIGHTS,
                title: 'Every night, stage by stage',
                body: 'Each day is a column and each five minutes a row, so years of nights fit in one picture. The ring gives every stretch its stage: deep, light, REM or awake. Zoom into a few weeks to tell them apart.',
                caption: 'Four years of an invented watch, a Garmin.',
            },
            {
                ...HEARTBEATS,
                title: 'Heart rate and its variability',
                body: 'The same grid with your pulse instead: low at night, higher by day, with a hole when the ring was charging. Heart rate variability is there too, for the nights.',
                caption: 'The same invented watch.',
            },
        ],
        questions: [
            {
                question: 'Where do I get the export?',
                answer: 'From your Oura account, in a browser rather than the app. It takes up to ten days.',
                link: { href: 'sources/oura', label: 'How to request it' },
            },
            {
                question: 'Do I need a membership?',
                answer: 'No. The export is there with or without one, and Buho is free.',
            },
            {
                question: 'Do I have to unzip it?',
                answer: 'No. Of the forty or so files inside, Buho reads the two that have the nights and the heart rate.',
            },
            {
                question: 'Where are my steps?',
                answer: 'Left out. The export has one total a day for them, and nothing on when you walked.',
            },
            {
                question: 'What about my scores?',
                answer: 'Sleep, readiness and activity scores are left out too. Buho shows the measures, not the marks Oura gives them.',
            },
            UPLOADED,
        ],
    },
    {
        id: 'apple-photos',
        title: 'Apple Photos library viewer',
        seoTitle: 'Apple Photos library viewer: scores and faces — Buho',
        description:
            'Open a Mac’s Photos library and see what the app never shows: a score for every picture, and every face it found. Free, and nothing is uploaded.',
        lede: 'Drop your Photos Library to see what Photos writes down about your pictures and never shows: 27 scores for each one, the faces it found, and its guesses about them. It opens in your browser, with no account and nothing to install.',
        drop: {
            title: 'Drop your Photos Library here',
            pickTitle: 'Pick your Photos Library',
            hint: 'From the Pictures folder of your Mac. Photos.sqlite alone works too, without the pictures.',
        },
        parts: [
            {
                ...PHOTOS,
                title: 'Every picture by date and hour',
                body: 'Each picture is a dot; point at one to see it. Filter by camera, by the app it came from, or by score, to find the best lit, or those Photos counts as failures.',
                caption: 'Four years of an invented library.',
            },
            {
                ...FACES,
                title: 'The faces it found',
                body: 'Every face is a dot, and those Photos finds alike sit together. Go through one person’s faces, with the age group, the smile or the glasses Photos guessed for each.',
                caption: 'The same invented library, with drawn faces.',
            },
        ],
        demo: { label: 'Try it with a sample library', module: 'photos' },
        questions: [
            {
                question: 'Where is the library?',
                answer: 'In the Pictures folder of your Mac, as Photos Library. There is nothing to export.',
                link: { href: 'sources/apple-photos', label: 'How to find it' },
            },
            {
                question: 'Does it open the pictures?',
                answer: 'Only the small previews Photos made, one at a time as they come on screen. Buho never opens the originals, and changes nothing.',
            },
            {
                question: 'What if my pictures are in iCloud?',
                answer: 'It works the same: the database and the previews are on the Mac, with everything your iPhone syncs to it.',
            },
            {
                question: 'Are the scores and the guesses right?',
                answer: 'They are Apple’s, shown as they are. Apple names the scores and explains none, and a guess about a face can be wrong.',
            },
            {
                question: 'What does it leave out?',
                answer: 'Albums, captions, the bin and the Hidden album. The library has to come from macOS Catalina or later.',
            },
            UPLOADED,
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
