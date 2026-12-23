import { resolve } from '$app/paths';
import type { ModuleId } from '#lib/data/modules.ts';
import type { SourceCount } from '#lib/data/queries/inventory.ts';
import { modulesFilledBy, type CatalogSource } from '#lib/data/sources/catalog.ts';

/**
 * Every guide there is, and the export each one describes.
 *
 * Each export is built differently, so a module fed by several has a guide per
 * source, at `/<module>/guide/<source>`; the others have a single one, at
 * `/<module>/guide`. An export filling several modules has one in each, about the
 * part of it that goes there.
 */

/** What a guide says it is about. */
export interface GuideAbout {
    /** The export's catalog id. */
    id: string;
    /** Short, for the row of guides. */
    label: string;
    /** The guide's title, the one a search result shows. */
    title: string;
    /** The tab's title. */
    seoTitle: string;
    description: string;
    /** What the article is about, for its structured data. */
    about: string;
}

interface ModuleGuides {
    /** The part of an export they cover, for one with guides in several modules. */
    topic: string;
    href: (source: string) => string;
    /** In the order the guides are listed; the first opens before anything is loaded. */
    about: readonly GuideAbout[];
}

const GUIDES = {
    listening: {
        topic: 'plays',
        href: (source) => resolve('/listening/guide/[source]', { source }),
        about: [
            {
                id: 'spotify',
                label: 'Spotify',
                title: 'Inside a Spotify streaming history',
                seoTitle: 'Spotify streaming history, explained play by play — Buho',
                description:
                    "What Spotify's extended streaming history records about every play: ms_played, reason_start, conn_country, incognito_mode and more, read play by play.",
                about: 'Spotify extended streaming history',
            },
            {
                id: 'apple-music',
                label: 'Apple Music',
                title: 'Inside an Apple Music play history',
                seoTitle: 'Apple Music Play Activity, explained play by play — Buho',
                description:
                    "What Apple's data export records about every Apple Music play: when it started and ended, End Reason Type, the device and the country, and why the artist is missing.",
                about: 'Apple Media Services data export (Apple Music Play Activity)',
            },
            {
                id: 'deezer',
                label: 'Deezer',
                title: 'Inside a Deezer listening history',
                seoTitle: 'Deezer listening history, explained play by play — Buho',
                description:
                    "What Deezer's personal data export records about every play: the song and its ISRC, how long you listened, the device and the IP address, read play by play.",
                about: 'Deezer personal data export',
            },
            {
                id: 'lastfm',
                label: 'Last.fm',
                title: 'Inside a Last.fm scrobbles export',
                seoTitle: 'Last.fm scrobbles export, explained scrobble by scrobble — Buho',
                description:
                    'What a Last.fm scrobbles export holds: the artist, album and title of every track your players reported, with its time, over every year since the first.',
                about: 'Last.fm scrobbles export',
            },
        ],
    },
    positions: {
        topic: 'GPS tracks',
        href: (source) => resolve('/positions/guide/[source]', { source }),
        about: [
            {
                id: 'google-timeline',
                label: 'Google Timeline',
                title: 'Inside a Google Timeline export',
                seoTitle: 'Google Timeline export, explained point by point — Buho',
                description:
                    'What a Google Maps Timeline export holds: visits, activities and the timelinePath points your phone recorded, read point by point, then day by day.',
                about: 'Google Maps Timeline export',
            },
            {
                id: 'garmin',
                label: 'Garmin',
                title: 'GPS tracks in a Garmin export',
                seoTitle: 'Garmin GPS tracks, explained point by point — Buho',
                description:
                    'What the activity files of a Garmin export hold: a position every second or two while an activity runs, with heart rate and altitude, read point by point, then outing by outing.',
                about: 'Garmin Connect data export',
            },
            {
                id: 'strava',
                label: 'Strava',
                title: 'Inside a Strava archive',
                seoTitle: 'Strava archive, explained point by point — Buho',
                description:
                    'What a Strava archive holds: one GPX, FIT or TCX file per activity, every point with its time, read point by point, then outing by outing.',
                about: 'Strava archive',
            },
            {
                id: 'arc',
                label: 'Arc',
                title: 'Inside an Arc Timeline export',
                seoTitle: 'Arc Timeline export, explained visit by visit — Buho',
                description:
                    'What an Arc Timeline export holds: the visits and trips of every day, a location every few seconds, read sample by sample, then day by day.',
                about: 'Arc Timeline export',
            },
            {
                id: 'dawarich',
                label: 'Dawarich',
                title: 'Inside a Dawarich export',
                seoTitle: 'Dawarich export, explained position by position — Buho',
                description:
                    'What a Dawarich export holds: a position every few seconds while you move, with the battery and the Wi-Fi of the moment, read point by point, then day by day.',
                about: 'Dawarich location history export',
            },
        ],
    },
    messages: {
        topic: 'messages',
        href: (source) => resolve('/messages/guide/[source]', { source }),
        about: [
            {
                id: 'whatsapp',
                label: 'WhatsApp',
                title: 'Inside a WhatsApp chat export',
                seoTitle: 'WhatsApp chat export, explained line by line — Buho',
                description:
                    'What a WhatsApp chat export holds: every message with its date, time and sender, enough to see when you write, to whom, and how fast the replies come.',
                about: 'WhatsApp chat export',
            },
            {
                id: 'messenger',
                label: 'Messenger',
                title: 'Inside a Messenger export',
                seoTitle: 'Messenger export, explained message by message — Buho',
                description:
                    'What the two downloads of your Messenger chats hold, encrypted or not: messages with their sender, time and reactions, enough to see when you write, to whom, and how fast the replies come.',
                about: 'Facebook Messenger data export',
            },
            {
                id: 'instagram',
                label: 'Instagram',
                title: 'Inside an Instagram messages export',
                seoTitle: 'Instagram messages export, explained message by message — Buho',
                description:
                    'What Instagram’s download of your direct messages holds: every message with its sender, time and reactions, enough to see when you write, to whom, and how fast the replies come.',
                about: 'Instagram data export',
            },
            {
                id: 'telegram',
                label: 'Telegram',
                title: 'Inside a Telegram export',
                seoTitle: 'Telegram export, explained message by message — Buho',
                description:
                    'What Telegram Desktop’s result.json holds: every chat and message with its sender, time and reactions, enough to see when you write, to whom, and how fast the replies come.',
                about: 'Telegram Desktop data export',
            },
            {
                id: 'imessage',
                label: 'iMessage',
                title: 'Inside the Messages database',
                seoTitle: 'iMessage chat.db, explained row by row — Buho',
                description:
                    'What chat.db, the database of Apple’s Messages app, holds: every iMessage and SMS with its time, sender and reactions, and no names. Read row by row, then day by day.',
                about: 'Apple Messages database (chat.db)',
            },
        ],
    },
    activity: {
        topic: 'activity',
        href: () => resolve('/activity/guide'),
        about: [
            {
                id: 'google-activity',
                label: 'Google My Activity',
                title: 'Inside a Google My Activity export',
                seoTitle: 'Google My Activity export, explained entry by entry — Buho',
                description:
                    'What a Google My Activity export lists: searches as typed, YouTube videos with their channels, Maps lookups, sometimes an approximate location, and never a duration.',
                about: 'Google My Activity export',
            },
        ],
    },
    steps: {
        topic: 'step counts',
        href: (source) => resolve('/steps/guide/[source]', { source }),
        about: [
            {
                id: 'garmin',
                label: 'Garmin',
                title: 'How a Garmin watch counts your steps',
                seoTitle: 'Garmin step counts, explained — Buho',
                description:
                    'What a Garmin export holds about your steps: two counters, walking and running, written now and then from midnight, and what they add up to day after day.',
                about: 'Garmin Connect data export',
            },
            {
                id: 'apple-health',
                label: 'Apple Health',
                title: 'Inside an Apple Health export',
                seoTitle: 'Apple Health export.xml, explained record by record — Buho',
                description:
                    'What the export.xml of the iPhone’s Health app holds: a record for every few minutes of steps, how fast you walk and how long your steps are, read line by line, then day by day.',
                about: 'Apple Health data export (export.xml)',
            },
            {
                id: 'fitbit',
                label: 'Fitbit',
                title: 'Step counts in a Fitbit export',
                seoTitle: 'Fitbit step counts from Google Takeout, explained — Buho',
                description:
                    'What the steps files of a Fitbit export hold: a count for every minute, in UTC, a file a month, and what they add up to day after day.',
                about: 'Fitbit data export (Google Takeout)',
            },
        ],
    },
    health: {
        topic: 'heart rate and sleep',
        href: (source) => resolve('/health/guide/[source]', { source }),
        about: [
            {
                id: 'garmin',
                label: 'Garmin',
                title: 'Heart rate, stress and sleep in a Garmin export',
                seoTitle: 'Garmin heart rate, stress and sleep, explained — Buho',
                description:
                    'What a Garmin watch writes about your heart rate, stress and breathing, every few minutes of every day it was worn, how its stress score is made, and what the export has of your nights.',
                about: 'Garmin Connect data export',
            },
            {
                id: 'apple-health',
                label: 'Apple Health',
                title: 'Heart rate and sleep in an Apple Health export',
                seoTitle: 'Apple Health heart rate and sleep, explained — Buho',
                description:
                    'What export.xml holds about your heart and your nights: every heart rate of an Apple Watch, its variability (SDNN), and sleep stage by stage, read line by line.',
                about: 'Apple Health data export (export.xml)',
            },
            {
                id: 'fitbit',
                label: 'Fitbit',
                title: 'Heart rate and sleep in a Fitbit export',
                seoTitle: 'Fitbit heart rate and sleep from Google Takeout, explained — Buho',
                description:
                    'What a Fitbit export from Google Takeout holds: a heart rate every few seconds, each night stage by stage, its variability (RMSSD), and which files are in UTC.',
                about: 'Fitbit data export (Google Takeout)',
            },
            {
                id: 'oura',
                label: 'Oura',
                title: 'Inside an Oura ring export',
                seoTitle: 'Oura data export, explained night by night — Buho',
                description:
                    'What sleepmodel.csv and heartrate.csv hold: a row a night, a digit for the stage of every five minutes, the heart rate and its variability (RMSSD).',
                about: 'Oura data export',
            },
        ],
    },
    photos: {
        topic: 'photos',
        href: () => resolve('/photos/guide'),
        about: [
            {
                id: 'apple-photos',
                label: 'Apple Photos',
                title: 'Inside an Apple Photos library',
                seoTitle: 'Inside an Apple Photos library — Buho',
                description:
                    'What the Apple Photos app stores about your pictures and never shows: a score for every picture, view counts, the faces it finds and its guesses about each person. Read from the Photos.sqlite database in your library.',
                about: 'Apple Photos library database (Photos.sqlite)',
            },
        ],
    },
    watching: {
        topic: 'viewings',
        href: (source) => resolve('/watching/guide/[source]', { source }),
        about: [
            {
                id: 'netflix',
                label: 'Netflix',
                title: 'Inside a Netflix account export',
                seoTitle: 'Netflix ViewingActivity.csv, explained row by row — Buho',
                description:
                    'What ViewingActivity.csv in a Netflix personal information export records: every start and length in UTC, the device, the country, autoplay and all the profiles of the account.',
                about: 'Netflix personal information export (ViewingActivity.csv)',
            },
            {
                id: 'prime-video',
                label: 'Prime Video',
                title: 'Inside a Prime Video viewing history',
                seoTitle: 'Prime Video Viewing History.csv, explained row by row — Buho',
                description:
                    'What Viewing History.csv in an Amazon data request records: every title played, trailers included, when it started, Seconds Viewed, the device, the country and autoplay.',
                about: 'Amazon personal data export (Prime Video Viewing History.csv)',
            },
            {
                id: 'apple-tv',
                label: 'Apple TV',
                title: 'Inside an Apple TV viewing history',
                seoTitle: 'Apple TV Video Play Activity.csv, explained row by row — Buho',
                description:
                    'What Video Play Activity.csv in Apple’s data export records: a row each time a video stops in the TV app, the series, the episode, the device, and how long you watched.',
                about: 'Apple Media Services data export (Video Play Activity.csv)',
            },
        ],
    },
} as const satisfies Record<ModuleId, ModuleGuides>;

/** The exports a module has a guide for. */
export type GuideId<M extends ModuleId = ModuleId> = (typeof GUIDES)[M]['about'][number]['id'];

/** The guides of a module, in the order they are listed. */
export const guidesOf = <M extends ModuleId>(
    module: M
): readonly (GuideAbout & { id: GuideId<M> })[] => GUIDES[module].about;

export const hasGuide = <M extends ModuleId>(module: M, source: string): source is GuideId<M> =>
    guidesOf(module).some(({ id }) => id === source);

export const guideAbout = (module: ModuleId, source: string): GuideAbout =>
    guidesOf(module).find(({ id }) => id === source)!;

/** The address of a module's guide about an export, null when it has none. */
export const guideHref = (module: ModuleId, source: string): string | null =>
    hasGuide(module, source) ? GUIDES[module].href(source) : null;

/**
 * The guide to open on: the one of the source with the most rows loaded, or the
 * first listed before there are any.
 */
export function mainGuide<M extends ModuleId>(module: M, counts: SourceCount[]): GuideId<M> {
    let best = guidesOf(module)[0].id;
    let most = 0;
    for (const { source, rows } of counts) {
        if (hasGuide(module, source) && rows > most) {
            best = source;
            most = rows;
        }
    }
    return best;
}

/** A guide about an export. */
export interface GuideLink {
    module: ModuleId;
    topic: string;
    href: string;
}

/**
 * The guides about this export, in sidebar order: the way out of a source's page
 * for whoever wants to know what is in the file before asking for it. The way
 * back is on every guide (`GuideHero`).
 */
export function guidesAbout(source: CatalogSource): GuideLink[] {
    return modulesFilledBy(source).flatMap(({ id }) => {
        const href = guideHref(id, source.id);
        return href ? [{ module: id, topic: GUIDES[id].topic, href }] : [];
    });
}
