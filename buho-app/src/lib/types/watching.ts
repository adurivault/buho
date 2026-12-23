/** The services whose films and series the Watching module holds, by catalog id. */
export type WatchingSource = 'netflix' | 'prime-video' | 'apple-tv';

export type ViewingKind = 'series' | 'film';

/**
 * One sitting in front of one title, from the moment it started. An episode
 * stopped halfway and finished the next day is two of them.
 */
export interface Viewing {
    source: WatchingSource;
    /** When it started: local wall-clock "YYYY-MM-DD HH:MM:SS". */
    timestamp: string;
    /** Local day "YYYY-MM-DD". */
    date: string;
    /** Whose it is, on an account several people share; '' when the export does not say. */
    profile: string;
    /** The title as the export writes it, episode and season included. */
    title: string;
    /** The series, or the film itself. */
    showTitle: string;
    kind: ViewingKind;
    /** "Season 2", as written; null for a film. */
    season: string | null;
    episode: string | null;
    episodeNumber: number | null;
    secondsWatched: number;
    /** The device as the service names it: "Apple iPhone 12". */
    device: string | null;
    deviceFamily: DeviceFamily;
    /** ISO code of the country it was watched from. */
    country: string | null;
    /** Whether it started on its own, with nobody pressing play; null when the export does not say. */
    autoplayed: boolean | null;
}

export type DeviceFamily = 'TV' | 'Console' | 'Computer' | 'Phone' | 'Tablet' | 'Other';
