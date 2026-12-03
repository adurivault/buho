import type {
    DayPlay,
    PlayLengthBin,
    PresenceCell,
    PresenceKind,
    StoredSpotifyRow,
} from '#lib/data/queries/listeningGuideQueries.ts';
import type { ConnectablePoint } from '#lib/data/queries/behaviorQueries.ts';
import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import { formatPlayReason } from '#lib/utils/spotify.ts';
import { dayKeyOf } from './listeningStory';
import { PLAY_LENGTH_BIN_MS } from '#lib/data/queries/listeningGuideQueries.ts';
import type { RawSpotifyEntry } from '#lib/data/sources/spotify/types.ts';
import { jsonScalar, type RecordLine } from './jsonListing';

/**
 * What the listening guide works out from its queries before drawing: plain
 * functions over plain rows, so each figure the prose quotes can be tested.
 */

/**
 * Spotify's own line between a listen and a pass: a play only counts as a
 * stream, for its charts and for royalties, once it has run for 30 seconds.
 */
export const STREAM_THRESHOLD_MS = 30_000;

export interface PlayLengthSummary {
    plays: number;
    /** Plays that stopped before {@link STREAM_THRESHOLD_MS}. */
    short: number;
    shortShare: number;
    /** The short plays' share of all the time played. */
    shortTimeShare: number;
}

export function summarisePlayLengths(bins: PlayLengthBin[]): PlayLengthSummary {
    const shortBins = STREAM_THRESHOLD_MS / PLAY_LENGTH_BIN_MS;
    let plays = 0;
    let short = 0;
    let minutes = 0;
    let shortMinutes = 0;
    for (const bin of bins) {
        plays += bin.plays;
        minutes += bin.minutes;
        if (bin.bin < shortBins) {
            short += bin.plays;
            shortMinutes += bin.minutes;
        }
    }
    return {
        plays,
        short,
        shortShare: plays > 0 ? short / plays : 0,
        shortTimeShare: minutes > 0 ? shortMinutes / minutes : 0,
    };
}

/** Every month from `first` to `last`, both `YYYY-MM`, inclusive. */
export function monthsBetween(first: string, last: string): string[] {
    const months: string[] = [];
    let year = Number(first.slice(0, 4));
    let month = Number(first.slice(5, 7));
    const endYear = Number(last.slice(0, 4));
    const endMonth = Number(last.slice(5, 7));
    if (!year || !month || !endYear || !endMonth) return months;
    while (year < endYear || (year === endYear && month <= endMonth)) {
        months.push(`${year}-${String(month).padStart(2, '0')}`);
        month += 1;
        if (month > 12) {
            month = 1;
            year += 1;
        }
    }
    return months;
}

export interface PresenceLane {
    lane: string;
    plays: number;
    /** First and last month with a play, `YYYY-MM`. */
    first: string;
    last: string;
    /** Months with plays: how many, and their share of that month's plays of this kind. */
    cells: Array<{ month: string; plays: number; share: number }>;
}

/**
 * One lane per device family or per country, in the order they first appear.
 *
 * A share rather than a count colours each month, so a quiet month spent on one
 * phone reads as clearly as a busy one, and a week abroad stands out against the
 * rest of its month.
 */
export function presenceLanes(cells: PresenceCell[], kind: PresenceKind): PresenceLane[] {
    const ofKind = cells.filter((cell) => cell.kind === kind);
    const monthTotals = new Map<string, number>();
    for (const cell of ofKind) {
        monthTotals.set(cell.month, (monthTotals.get(cell.month) ?? 0) + cell.plays);
    }

    const lanes = new Map<string, PresenceLane>();
    for (const cell of ofKind) {
        let lane = lanes.get(cell.lane);
        if (!lane) {
            lane = { lane: cell.lane, plays: 0, first: cell.month, last: cell.month, cells: [] };
            lanes.set(cell.lane, lane);
        }
        lane.plays += cell.plays;
        if (cell.month < lane.first) lane.first = cell.month;
        if (cell.month > lane.last) lane.last = cell.month;
        lane.cells.push({
            month: cell.month,
            plays: cell.plays,
            share: cell.plays / (monthTotals.get(cell.month) ?? cell.plays),
        });
    }

    return [...lanes.values()]
        .map((lane) => ({
            ...lane,
            cells: lane.cells.sort((a, b) => (a.month < b.month ? -1 : 1)),
        }))
        .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : b.plays - a.plays));
}

let regionNames: Intl.DisplayNames | null | undefined;

/** `JP` → "Japan", in the browser's language; the code itself where that fails. */
export function countryName(code: string): string {
    if (regionNames === undefined) {
        try {
            regionNames = new Intl.DisplayNames(undefined, { type: 'region' });
        } catch {
            regionNames = null;
        }
    }
    try {
        return regionNames?.of(code.toUpperCase()) ?? code;
    } catch {
        return code;
    }
}

/** The lane with the most plays: for countries, where the rest of the export happened. */
export function busiestLane<T extends PresenceLane>(lanes: T[]): T | null {
    return lanes.reduce<T | null>(
        (best, lane) => (!best || lane.plays > best.plays ? lane : best),
        null
    );
}

/* --- one row, as the file holds it ---------------------------------------- */

/**
 * The row the guide shows before anything is loaded. Invented: the names, the
 * track id and the address are nobody's (`203.0.113.0/24` is reserved for
 * documentation), and the address is masked on screen anyway.
 */
export const EXAMPLE_ROW: RawSpotifyEntry = {
    ts: '2024-03-14T07:52:31Z',
    platform: 'android',
    ms_played: 212_040,
    conn_country: 'FR',
    ip_addr: '203.0.113.24',
    master_metadata_track_name: 'Paper Lanterns',
    master_metadata_album_artist_name: 'Hollow Pines',
    master_metadata_album_album_name: 'Low Tide Hours',
    spotify_track_uri: 'spotify:track:5mXkQ2wL9vTnB3cR8aYh1J',
    episode_name: null,
    episode_show_name: null,
    spotify_episode_uri: null,
    reason_start: 'trackdone',
    reason_end: 'trackdone',
    shuffle: false,
    skipped: false,
    offline: false,
    offline_timestamp: 1_710_402_539,
    incognito_mode: false,
};

/**
 * The stored local time back as the export wrote it: UTC, ISO 8601, no
 * milliseconds.
 *
 * The import read `ts` into this browser's time zone, so reading the wall-clock
 * string back in the same zone returns the same instant — except in the hour a
 * clock change repeats, where either reading is a guess.
 */
export function utcStampOf(localTimestamp: string): string {
    const parsed = new Date(localTimestamp.replace(' ', 'T'));
    if (Number.isNaN(parsed.getTime())) return localTimestamp;
    return parsed.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * A stored Spotify row in the file's own shape, as far as `plays` can give it
 * back. Two fields cannot be: `offline_timestamp`, which the import does not
 * keep, and `skipped`, which it recomputes from `reason_end` — so both are left
 * out rather than shown with a value the file never held.
 */
export function entryFromStoredRow(row: StoredSpotifyRow): Partial<RawSpotifyEntry> {
    const podcast = row.mediaType === 'podcast';
    return {
        ts: utcStampOf(row.playedAt),
        platform: row.platform ?? undefined,
        ms_played: row.msPlayed ?? undefined,
        conn_country: row.country ?? undefined,
        ip_addr: 'masked',
        master_metadata_track_name: podcast ? null : row.track,
        master_metadata_album_artist_name: podcast ? null : row.artist,
        master_metadata_album_album_name: podcast ? null : row.album,
        spotify_track_uri: podcast ? null : row.trackUri,
        episode_name: row.episodeName,
        episode_show_name: row.episodeShowName,
        spotify_episode_uri: row.episodeUri,
        reason_start: row.reasonStart ?? undefined,
        reason_end: row.reasonEnd ?? undefined,
        shuffle: row.shuffle ?? undefined,
        offline: row.offline ?? undefined,
        incognito_mode: row.incognitoMode ?? undefined,
    };
}

/** What the page prints instead of an IP address, ours or anybody's. */
export const MASKED_ADDRESS = '•••.•••.•••.•••';

/** The fields of a row, in the order the file writes them. */
const FILE_ORDER: Array<keyof RawSpotifyEntry> = [
    'ts',
    'platform',
    'ms_played',
    'conn_country',
    'ip_addr',
    'master_metadata_track_name',
    'master_metadata_album_artist_name',
    'master_metadata_album_album_name',
    'spotify_track_uri',
    'episode_name',
    'episode_show_name',
    'spotify_episode_uri',
    'reason_start',
    'reason_end',
    'shuffle',
    'skipped',
    'offline',
    'offline_timestamp',
    'incognito_mode',
];

/**
 * A few words beside one field: what the value says when there is one to read,
 * what the field is for otherwise.
 */
function rowNote(
    key: keyof RawSpotifyEntry,
    entry: Partial<RawSpotifyEntry>,
    localTime: string | undefined
): string {
    const podcast = entry.episode_name != null;
    const value = entry[key];
    switch (key) {
        case 'ts':
            return localTime ? `Ended ${localTime}, your time` : 'When the play ended, in UTC';
        case 'platform':
            return 'The device';
        case 'ms_played':
            return typeof value === 'number'
                ? `Played for ${clockLength(value)}`
                : 'How long it played';
        case 'conn_country':
            return typeof value === 'string' ? `Connected from ${countryName(value)}` : 'Country';
        case 'ip_addr':
            return 'IP address, not shown here';
        case 'master_metadata_track_name':
            return podcast ? 'Song fields: empty for a podcast' : 'Track';
        case 'master_metadata_album_artist_name':
            return podcast ? '' : 'Artist';
        case 'master_metadata_album_album_name':
            return podcast ? '' : 'Album';
        case 'spotify_track_uri':
            return podcast ? '' : "The track's permanent id";
        case 'episode_name':
            return podcast ? 'Episode' : 'Podcast fields: empty for a song';
        case 'episode_show_name':
            return podcast ? 'Show' : '';
        case 'spotify_episode_uri':
            return podcast ? "The episode's permanent id" : '';
        case 'reason_start':
            return typeof value === 'string'
                ? `Started: ${formatPlayReason(value, 'start')}`
                : 'Why it started';
        case 'reason_end':
            return typeof value === 'string'
                ? `Stopped: ${formatPlayReason(value, 'end')}`
                : 'Why it stopped';
        case 'shuffle':
            return value ? 'Shuffle was on' : 'Shuffle was off';
        case 'skipped':
            return "Spotify's flag; Buho reads reason_end";
        case 'offline':
            return value ? 'Played offline' : 'Played online';
        case 'offline_timestamp':
            return 'Not used by Buho';
        case 'incognito_mode':
            return value ? 'Private session' : 'Not a private session';
        default:
            return '';
    }
}

/**
 * The row as the file prints it, field by field in the file's order, each
 * with its note. `localTime` is the end of the play on the reader's clock,
 * already worded, when the row is theirs.
 */
export function rowListing(entry: Partial<RawSpotifyEntry>, localTime?: string): RecordLine[] {
    const keys = FILE_ORDER.filter((key) => entry[key] !== undefined);
    return [
        { value: '{' },
        ...keys.map((key, index) => ({
            indent: 1,
            key,
            ...(key === 'ip_addr'
                ? { value: `"${MASKED_ADDRESS}"`, tone: 'string' as const }
                : jsonScalar(entry[key])),
            comma: index < keys.length - 1,
            note: rowNote(key, entry, localTime),
        })),
        { value: '}' },
    ];
}

/* --- one day of plays ---------------------------------------------------- */

/** The codes that end a play early, in Buho's reading of a skip. */
const EARLY_ENDS = new Set(['fwdbtn', 'backbtn', 'endplay']);

/** Whether a play counts as thrown away: stopped early, or under 30 seconds. */
export function isThrownAway(play: DayPlay): boolean {
    return (
        (play.reasonEnd !== null && EARLY_ENDS.has(play.reasonEnd)) ||
        (play.msPlayed !== null && play.msPlayed < STREAM_THRESHOLD_MS)
    );
}

/**
 * A bar per play, from when it started to when it ended. The export stamps the
 * end; the start is that less what was played.
 *
 * A mark's id is its index in the day, not its timestamp: skip fast enough and
 * Spotify stamps several plays with the same second, and the day line keys its
 * marks by id.
 */
export function playMarks(plays: DayPlay[]): DayMark[] {
    return plays.map((play, index) => {
        const minutes = (play.msPlayed ?? 0) / 60_000;
        const lines = [play.artist ?? 'Unknown artist', play.playedAt.slice(11, 16)];
        if (play.msPlayed !== null) lines.push(`Played for ${clockLength(play.msPlayed)}`);
        return {
            id: String(index),
            start: Math.max(0, play.endMinute - minutes),
            end: play.endMinute,
            title: play.track ?? 'Unknown track',
            lines,
            faint: isThrownAway(play),
        };
    });
}

/** The play a day opens on: its longest, which is never a skip if there is anything else. */
export function defaultPlay(plays: DayPlay[]): DayPlay | null {
    return plays.reduce<DayPlay | null>(
        (best, play) => (!best || (play.msPlayed ?? 0) > (best.msPlayed ?? 0) ? play : best),
        null
    );
}

/** The days there are, in order, from a history's points. */
export function playDays(points: ConnectablePoint[]): string[] {
    return [...new Set(points.map(dayKeyOf))].sort();
}

/** `212040` → `3:32`: how a play length reads next to its milliseconds. */
export function clockLength(ms: number): string {
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A share as a whole percentage, or with one decimal under 10%: "37%", "4.2%". */
export function percent(share: number): string {
    const value = share * 100;
    if (value > 0 && value < 10) return `${(Math.round(value * 10) / 10).toLocaleString()}%`;
    return `${Math.round(value).toLocaleString()}%`;
}
