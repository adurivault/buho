import type { CsvRow } from '#lib/data/formats/csv.ts';
import type { Play } from '#lib/types/play.ts';
import { wallClock } from '#lib/utils/dates.ts';
import { ArtistIndex, nameKey } from './artists';

/**
 * Apple Music's plays, out of `Apple Music Play Activity.csv`: a row each time
 * something stopped playing.
 *
 * Which is not a row per play. A pause, a call or a jump ahead ends one row and
 * starts another, so a song heard with an interruption is written twice. Those
 * are put back together here, or a pause would count as a skip and a song paused
 * three times as four.
 *
 * Only these columns are read, by name: the file has some forty more, and Apple
 * moves them around.
 */
export const PLAY_COLUMNS = [
    'Event Type',
    'Event Start Timestamp',
    'Event End Timestamp',
    'UTC Offset In Seconds',
    'Play Duration Milliseconds',
    'Media Duration In Milliseconds',
    'Start Position In Milliseconds',
    'Song Name',
    // What older exports call the song.
    'Content Name',
    'Album Name',
    'Container Album Name',
    'Artist Name',
    'Container Artist Name',
    'End Reason Type',
    'Media Type',
    'Offline',
    'Shuffle Play',
    'Build Version',
    'Device Type',
    'Device OS Name',
    'ISO Country',
    'Client IP Address',
] as const;

export type PlayRow = CsvRow<(typeof PLAY_COLUMNS)[number]>;

/** One row, once its times and lengths are numbers. */
interface Stretch {
    title: string;
    album: string;
    artist: string;
    container: string;
    startMs: number;
    endMs: number;
    /** Minutes the listener's clock was ahead of UTC; null when the row does not say. */
    offset: number | null;
    playedMs: number;
    /** How far into the song it began, null when unknown. */
    fromMs: number | null;
    lengthMs: number | null;
    ended: string;
    device: string;
    country: string | null;
    ip: string | null;
    offline: boolean | null;
    shuffle: boolean | null;
}

/** A pause longer than this, and the song was put on again rather than resumed. */
const RESUMED_WITHIN_MS = 30_000;
/** A row beginning closer than this to the start of the song is the song starting over. */
const FROM_THE_TOP_MS = 1_000;

/**
 * Apple's reasons in the words Spotify has for the same thing, which is what the
 * pages know: whether a song was left before its end is told by them.
 */
const REASONS: Record<string, string> = {
    NATURAL_END_OF_TRACK: 'trackdone',
    TRACK_SKIPPED_FORWARDS: 'fwdbtn',
    TRACK_SKIPPED_BACKWARDS: 'backbtn',
    MANUALLY_SELECTED_PLAYBACK_OF_A_DIFF_ITEM: 'endplay',
};

/** Apple's own code for a reason as it is stored. */
export const appleReason = (stored: string): string =>
    Object.keys(REASONS).find((code) => REASONS[code] === stored) ?? stored.toUpperCase();

const SKIPS = new Set(['fwdbtn', 'backbtn', 'endplay']);

/** An instant: always UTC, whether or not the file says so. */
export function instantOf(text: string): number | null {
    const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)/.exec(text);
    const ms = match ? Date.parse(`${match[1]}T${match[2]}Z`) : NaN;
    return Number.isNaN(ms) ? null : ms;
}

const numberOf = (text: string): number | null => {
    const value = text === '' ? NaN : Number(text);
    return Number.isFinite(value) ? value : null;
};

const flagOf = (text: string): boolean | null =>
    text === '' ? null : /^(true|yes|1)$/i.test(text);

/** The device family, in the words of the other services. */
export function deviceFamily(device: string): string {
    if (!device) return 'Unknown';
    // The web player names the browser's system too, so it comes first.
    if (/musickit|\bweb\b|browser/i.test(device)) return 'Web';
    if (/android/i.test(device)) return 'Android';
    if (/windows/i.test(device)) return 'Windows';
    if (/iphone|ipad|ipod|\bios\b|iphone ?os/i.test(device)) return 'iOS';
    if (/mac ?os|macintosh|os ?x/i.test(device)) return 'macOS';
    return 'Other';
}

/** One row as a stretch of listening; null for what is none. */
export function stretchOf(row: PlayRow): Stretch | null {
    // Lyrics opened, a queue changed: the same file logs them. Older ones have no type.
    if (row['Event Type'] && row['Event Type'] !== 'PLAY_END') return null;
    if (/video/i.test(row['Media Type'])) return null;
    const title = row['Song Name'] || row['Content Name'];
    const start = instantOf(row['Event Start Timestamp']);
    const end = instantOf(row['Event End Timestamp']);
    if (!title || (start === null && end === null)) return null;

    const lengthMs = numberOf(row['Media Duration In Milliseconds']);
    const written = numberOf(row['Play Duration Milliseconds']);
    const playedMs = Math.max(0, written ?? (end !== null && start !== null ? end - start : 0));
    // A song that failed to load was not listened to.
    if (playedMs === 0) return null;
    const offset = numberOf(row['UTC Offset In Seconds']);
    const startMs = start ?? end! - playedMs;
    return {
        title,
        album: row['Album Name'] || row['Container Album Name'],
        artist: row['Artist Name'],
        container: row['Container Artist Name'],
        startMs,
        endMs: end !== null && end >= startMs ? end : startMs + playedMs,
        offset: offset === null ? null : offset / 60,
        playedMs,
        fromMs: numberOf(row['Start Position In Milliseconds']),
        lengthMs: lengthMs !== null && lengthMs > 0 ? lengthMs : null,
        ended: REASONS[row['End Reason Type']] ?? row['End Reason Type'].toLowerCase(),
        device:
            row['Build Version'] || [row['Device Type'], row['Device OS Name']].join(' ').trim(),
        country: row['ISO Country'] || null,
        ip: row['Client IP Address'] || null,
        offline: flagOf(row.Offline),
        shuffle: row['Shuffle Play'] ? /_ON$|^true$/i.test(row['Shuffle Play']) : null,
    };
}

/** Whether `next` is `last` going on after a pause. */
const goesOn = (last: Stretch, next: Stretch): boolean =>
    next.title === last.title &&
    next.album === last.album &&
    next.startMs - last.endMs <= RESUMED_WITHIN_MS &&
    last.ended !== 'trackdone' &&
    (next.fromMs === null || next.fromMs >= FROM_THE_TOP_MS);

/** The stretches with every song put back in one piece, in the order they were played. */
function inOnePiece(stretches: Stretch[]): Stretch[] {
    const songs: Stretch[] = [];
    const seen = new Set<string>();
    for (const next of [...stretches].sort((a, b) => a.startMs - b.startMs)) {
        // The same file dropped twice, or a row Apple wrote twice.
        const key = `${next.startMs}|${next.endMs}|${next.title}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const last = songs.at(-1);
        if (!last || !goesOn(last, next)) {
            songs.push({ ...next });
            continue;
        }
        last.playedMs += next.playedMs;
        last.endMs = Math.max(last.endMs, next.endMs);
        last.lengthMs ??= next.lengthMs;
        last.ended = next.ended;
    }
    return songs;
}

/**
 * A `Date` whose own clock reads what the listener's did, as the table takes it.
 * Without the offset it was at, the instant itself: the browser's clock then.
 */
function onTheClock(ms: number, offset: number | null): Date {
    return offset === null ? new Date(ms) : new Date(wallClock(ms, offset).replace(' ', 'T'));
}

/** The plays of one export, in order. */
export function playsOf(stretches: Stretch[], artists: ArtistIndex): Play[] {
    const songs = inOnePiece(stretches);
    artists.settle(new Set(songs.map(({ title }) => nameKey(title))));

    return songs.map((song): Play => {
        // Going back over a passage can add up to more than the song.
        const msPlayed = Math.round(Math.min(song.playedMs, song.lengthMs ?? Infinity));
        const timestamp = onTheClock(song.endMs, song.offset);
        const date = new Date(timestamp);
        date.setHours(0, 0, 0, 0);
        const day = wallClock(song.startMs, song.offset ?? 0)
            .slice(0, 10)
            .replaceAll('-', '');
        return {
            source: 'apple-music',
            timestamp,
            date,
            msPlayed,
            trackName: song.title,
            artistName:
                song.artist ||
                artists.find({
                    title: song.title,
                    album: song.album,
                    container: song.container,
                    day,
                }),
            albumName: song.album || null,
            trackUri: null,
            isrc: null,
            platform: song.device || null,
            platformClean: deviceFamily(song.device),
            country: song.country,
            ipAddr: song.ip,
            skipped: song.ended ? SKIPS.has(song.ended) : null,
            shuffle: song.shuffle,
            offline: song.offline,
            reasonStart: null,
            reasonEnd: song.ended || null,
            episodeName: null,
            episodeShowName: null,
            episodeUri: null,
            incognitoMode: null,
            mediaType: 'track',
        };
    });
}
