import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type {
    CameraMonth,
    DayPhoto,
    OriginMonth,
    PhotoDay,
    ScoredPhoto,
    StoredPhotoRow,
} from '#lib/data/queries/photosGuideQueries.ts';
import type { PhotoScoreId, PhotoSubtype } from '#lib/types/photos.ts';
import type { JsonTone, RecordLine } from './jsonListing';

/**
 * What the photos guide draws, worked out from rows: one photo put back into
 * the library's columns, the marks of a day, and the figures' series.
 *
 * Nothing here reads the page or the database, so every rule is tested on
 * invented rows.
 */

/** Seconds from the Unix epoch to Core Data's, 2001-01-01T00:00:00Z. */
export const CORE_DATA_EPOCH = 978_307_200;

/** Photos' code for each kind of shot, `ZKINDSUBTYPE`; 0 is a plain photo or video. */
export const SUBTYPE_CODES: Record<PhotoSubtype, number> = {
    panorama: 1,
    live: 2,
    screenshot: 10,
    'slow-mo': 101,
    'time-lapse': 102,
    'screen-recording': 103,
};

const SUBTYPE_WORDS: Record<PhotoSubtype, string> = {
    panorama: 'a panorama',
    live: 'a Live Photo',
    screenshot: 'a screenshot',
    'slow-mo': 'a slow-motion video',
    'time-lapse': 'a time-lapse',
    'screen-recording': 'a screen recording',
};

/** The UTC instant of a local wall-clock time taken at `offsetMinutes` from UTC, in ms. */
export function instantOf(timestamp: string, offsetMinutes: number | null): number {
    const local = Date.parse(`${timestamp.slice(0, 19).replace(' ', 'T')}Z`);
    return local - (offsetMinutes ?? 0) * 60_000;
}

/** `ZDATECREATED` for a photo taken then and there: seconds since 2001 began, in UTC. */
export function coreDataSeconds(timestamp: string, offsetMinutes: number | null): number {
    return Math.round(instantOf(timestamp, offsetMinutes) / 1000) - CORE_DATA_EPOCH;
}

/** A value as `sqlite3` prints it, with the tone the listing draws it in. */
export function sqlScalar(value: string | number | boolean | null | undefined): {
    value: string;
    tone: JsonTone;
} {
    if (value === null || value === undefined) return { value: 'NULL', tone: 'null' };
    if (typeof value === 'boolean') return { value: value ? '1' : '0', tone: 'number' };
    if (typeof value === 'number') return { value: String(value), tone: 'number' };
    return { value: `'${value.replace(/'/g, "''")}'`, tone: 'string' };
}

/** The longest text value the row prints in full (a uuid), so the notes beside it keep their room. */
const CLIP = 36;

/** A long text cut short with an ellipsis inside its quotes. */
function clip<T>(value: T): T {
    return typeof value === 'string' && value.length > CLIP
        ? (`${value.slice(0, CLIP - 1)}…` as T)
        : value;
}

/** "+02:00", "−05:30". */
export function offsetLabel(offsetMinutes: number): string {
    const sign = offsetMinutes < 0 ? '−' : '+';
    const abs = Math.abs(offsetMinutes);
    return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** A score at the four decimals Photos' own values are worth reading at. */
const score = (value: number | undefined) =>
    value === undefined ? null : Math.round(value * 10_000) / 10_000;

/** An instant as "2023-07-14 16:42 UTC": the same in every locale, like the row itself. */
export function utcMoment(instantMs: number): string {
    return `${new Date(instantMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * One photo as `Photos.sqlite` holds it: its row in `ZASSET` and in the three
 * tables beside it, the values put back the way the library writes them.
 *
 * Rebuilt from what Buho stored, so the columns Buho never keeps are left
 * out and a burst's id, which Buho only notes the presence of, shows as `…`.
 * `ZLATITUDE` and `ZLONGITUDE` are −180 where no place was recorded, as in
 * the file.
 */
export function assetListing(row: StoredPhotoRow): RecordLine[] {
    const created = coreDataSeconds(row.timestamp, row.utcOffsetMinutes);
    const instant = (created + CORE_DATA_EPOCH) * 1000;
    const offset = row.utcOffsetMinutes;
    const subtype = row.subtype ? SUBTYPE_CODES[row.subtype] : 0;
    const located = row.lat != null && row.lon != null;
    const line = (
        key: string,
        value: string | number | boolean | null | undefined,
        note?: string,
        muted?: boolean
    ): RecordLine => ({ indent: 1, key, ...sqlScalar(clip(value)), note, muted });
    const table = (name: string, note: string): RecordLine => ({
        value: name,
        tone: 'plain',
        note,
    });

    const lines: RecordLine[] = [
        table('ZASSET', 'One row per photo or video'),
        line('ZUUID', row.uuid, 'Its id; its files are named after it'),
        line('ZDATECREATED', created, `Seconds from 2001: ${utcMoment(instant)}`),
        line(
            'ZKIND',
            row.kind === 'video' ? 1 : 0,
            row.kind === 'video' ? '1: a video' : '0: a photo'
        ),
        line(
            'ZKINDSUBTYPE',
            subtype,
            row.subtype ? `${subtype}: ${SUBTYPE_WORDS[row.subtype]}` : '0: nothing special'
        ),
        line('ZWIDTH', row.width, 'Pixels of the original'),
        line('ZHEIGHT', row.height),
        line(
            'ZLATITUDE',
            located ? row.lat : -180,
            located ? 'Where it was taken' : '−180: no place recorded'
        ),
        line('ZLONGITUDE', located ? row.lon : -180),
        line('ZFAVORITE', row.favorite, row.favorite ? '1: in Favourites' : undefined),
        line(
            'ZAVALANCHEUUID',
            row.burst ? '…' : null,
            row.burst
                ? `The burst it is the kept frame of, ${row.burstFrames ?? 1} frames`
                : 'Not part of a burst'
        ),
        line(
            'ZDURATION',
            row.kind === 'video' ? (row.durationSeconds ?? 0) : 0,
            row.kind === 'video' ? 'Seconds of video' : undefined
        ),
        line('ZOVERALLAESTHETICSCORE', score(row.scores.overall), 'Photos’ overall score, 0 to 1'),
        line('ZTRASHEDSTATE', 0, '1 in the trash: left out'),
        line('ZHIDDEN', 0, '1 in the Hidden album: left out'),

        table('ZADDITIONALASSETATTRIBUTES', 'Joined on ZASSET'),
        line(
            'ZTIMEZONEOFFSET',
            offset == null ? null : offset * 60,
            offset == null
                ? 'No offset recorded: the time is read as UTC'
                : `${offsetLabel(offset)}: ${utcMoment(instant + offset * 60_000).slice(11, 16)} there`
        ),
        line('ZORIGINALFILENAME', row.filename),
        line(
            'ZIMPORTEDBYBUNDLEIDENTIFIER',
            row.importedByApp,
            row.importedByApp ? 'The app that added it' : 'Not recorded on older pictures'
        ),
        line('ZIMPORTEDBYDISPLAYNAME', row.importedByName),
        line(
            'ZCAMERACAPTUREDEVICE',
            row.selfie ? 1 : 0,
            row.selfie ? '1: the front camera' : undefined
        ),
        line('ZVIEWCOUNT', row.views, 'Times opened, as Photos counts them'),
        {
            indent: 1,
            key: 'ZREVERSELOCATIONDATA',
            ...(located ? { value: "x'62706c69…'", tone: 'plain' as const } : sqlScalar(null)),
            note: 'Place names Photos looked up, as a binary plist: not read',
            muted: true,
        },

        table('ZEXTENDEDATTRIBUTES', 'The original file’s EXIF'),
        line('ZCAMERAMAKE', row.cameraMake),
        line(
            'ZCAMERAMODEL',
            row.cameraModel,
            row.cameraModel ? undefined : 'No camera in the file'
        ),
        line('ZLENSMODEL', row.lens),

        table('ZCOMPUTEDASSETATTRIBUTES', 'What Photos’ models computed'),
        line(
            'ZPLEASANTCOMPOSITIONSCORE',
            score(row.scores.pleasant_composition),
            'From −1 to 1, like most of these'
        ),
        line('ZFAILURESCORE', score(row.scores.failure)),
        { indent: 1, value: '… and about twenty more scores', tone: 'plain', muted: true },
    ];
    return lines;
}

/** The package as the Finder's "Show Package Contents" opens it, folded. */
export const LIBRARY_LINES: RecordLine[] = [
    {
        value: 'Photos Library.photoslibrary/',
        tone: 'plain',
        note: 'In Pictures, shown as one file',
    },
    { indent: 1, value: 'database/', tone: 'plain' },
    {
        indent: 2,
        value: 'Photos.sqlite',
        tone: 'string',
        note: 'Every picture, face and album: read whole',
    },
    {
        indent: 2,
        value: 'Photos.sqlite-wal',
        tone: 'string',
        note: 'Changes not yet folded in: read with it',
    },
    { indent: 2, value: 'search/', tone: 'plain', note: 'The search index: not read', muted: true },
    { indent: 1, value: 'resources/', tone: 'plain' },
    {
        indent: 2,
        value: 'derivatives/',
        tone: 'string',
        note: 'Previews Photos made: read one at a time, as they show',
    },
    {
        indent: 2,
        value: 'journals/',
        tone: 'plain',
        note: 'A log of changes to the database: not read',
        muted: true,
    },
    {
        indent: 1,
        value: 'originals/',
        tone: 'plain',
        note: 'The pictures and videos themselves: not read',
        muted: true,
    },
    {
        indent: 1,
        value: 'private/',
        tone: 'plain',
        note: 'Analysis caches, the graph behind Memories: not read',
        muted: true,
    },
    {
        indent: 1,
        value: 'scopes/',
        tone: 'plain',
        note: 'Shared albums, pictures shared in Messages: not read',
        muted: true,
    },
];

/** An invented photo, for the row before a library is dropped. */
export const EXAMPLE_PHOTO: StoredPhotoRow = {
    uuid: '6F1C2A9E-3B47-4D8E-9A15-0C7E5B2D8F40',
    timestamp: '2023-07-14 18:42:07',
    utcOffsetMinutes: 120,
    kind: 'photo',
    subtype: 'live',
    filename: 'IMG_4821.HEIC',
    width: 4032,
    height: 3024,
    lat: null,
    lon: null,
    favorite: true,
    selfie: false,
    burst: false,
    burstFrames: null,
    durationSeconds: null,
    cameraMake: 'Apple',
    cameraModel: 'iPhone 15',
    lens: 'iPhone 15 back dual wide camera 6.86mm f/1.6',
    importedByApp: 'com.apple.camera',
    importedByName: 'Camera',
    views: 7,
    scores: { overall: 0.6831, pleasant_composition: 0.4127, failure: -0.8713 },
};

/** A day spread over this many minutes counts as a whole day; longer earns nothing more. */
const FULL_DAY = 14 * 60;

/**
 * The day the day step opens on: one with many pictures spread over many
 * hours. Each day scores its count times its spread (up to fourteen hours);
 * the busiest one per cent of days are left out, being too full to read on
 * one line, and the latest day wins a tie.
 */
export function pickPhotoDay(days: PhotoDay[]): string | null {
    if (days.length === 0) return null;
    const counts = days.map((day) => day.items).sort((a, b) => a - b);
    // Only a library of a hundred days or more has a top one per cent to leave out.
    const ceiling =
        counts.length >= 100 ? counts[Math.floor((counts.length - 1) * 0.99)] : Infinity;
    const pool = days.filter((day) => day.items <= ceiling);
    const score = (day: PhotoDay) => day.items * Math.min(FULL_DAY, Math.max(0, day.spanMinutes));
    let best: PhotoDay | null = null;
    for (const day of pool.length > 0 ? pool : days) {
        if (
            !best ||
            score(day) > score(best) ||
            (score(day) === score(best) && day.date > best.date)
        ) {
            best = day;
        }
    }
    return best?.date ?? null;
}

/** What a shot is called in the day's tooltips. */
export function shotWord(photo: Pick<DayPhoto, 'kind' | 'subtype'>): string {
    if (photo.subtype === 'screenshot') return 'Screenshot';
    if (photo.subtype === 'screen-recording') return 'Screen recording';
    if (photo.subtype === 'live') return 'Live Photo';
    if (photo.subtype === 'panorama') return 'Panorama';
    if (photo.kind === 'video') return 'Video';
    return 'Photo';
}

/**
 * A day's photos as marks on its line: a tick for a photo, a bar as long as a
 * video lasted, screenshots set back.
 */
export function photoMarks(photos: DayPhoto[]): DayMark[] {
    return photos.map((photo, index) => {
        const lines = [photo.origin === shotWord(photo) ? '' : `Added by ${photo.origin}`];
        if (photo.burstFrames) lines.push(`Kept from a burst of ${photo.burstFrames} frames`);
        if (photo.filename) lines.push(photo.filename);
        return {
            id: String(index),
            start: photo.minute,
            end:
                photo.kind === 'video' && photo.durationSeconds
                    ? photo.minute + photo.durationSeconds / 60
                    : undefined,
            title: `${photo.time.slice(0, 5)} · ${shotWord(photo)}`,
            lines: lines.filter(Boolean),
            faint: photo.subtype === 'screenshot' || photo.subtype === 'screen-recording',
        };
    });
}

/** Every month from `first` to `last`, "YYYY-MM", both included. */
export function monthsBetween(first: string, last: string): string[] {
    const months: string[] = [];
    let [year, month] = first.split('-').map(Number);
    const [endYear, endMonth] = last.split('-').map(Number);
    if (![year, month, endYear, endMonth].every(Number.isFinite)) return months;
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

export interface OriginSeries {
    months: string[];
    /** The apps drawn, most pictures first; "Other" last when anything was folded. */
    keys: string[];
    /** One row per month: each key's pictures that month. */
    rows: Array<Record<string, number> & { month: string }>;
    totals: Array<{ origin: string; items: number }>;
}

/**
 * The apps behind the pictures, month by month: the `keep` that added the
 * most, and every other folded into "Other". Months without a picture are
 * there with zeros, so the stream does not jump over them.
 */
export function originSeries(rows: OriginMonth[], keep = 6): OriginSeries {
    const byOrigin = new Map<string, number>();
    for (const row of rows) byOrigin.set(row.origin, (byOrigin.get(row.origin) ?? 0) + row.items);
    const ranked = [...byOrigin.entries()]
        .map(([origin, items]) => ({ origin, items }))
        .sort((a, b) => b.items - a.items || a.origin.localeCompare(b.origin));
    const kept = ranked.slice(0, ranked.length > keep + 1 ? keep : ranked.length);
    const folded = ranked.slice(kept.length);
    const keys = kept.map((entry) => entry.origin);
    const totals = [...kept];
    if (folded.length > 0) {
        keys.push('Other');
        totals.push({
            origin: 'Other',
            items: folded.reduce((sum, entry) => sum + entry.items, 0),
        });
    }
    const monthKeys = rows.map((row) => row.month).sort();
    const months =
        monthKeys.length > 0 ? monthsBetween(monthKeys[0], monthKeys[monthKeys.length - 1]) : [];
    const index = new Map(months.map((month, i) => [month, i]));
    const series = months.map((month) => {
        const entry = { month } as Record<string, number> & { month: string };
        for (const key of keys) entry[key] = 0;
        return entry;
    });
    const keptSet = new Set(keys);
    for (const row of rows) {
        const at = index.get(row.month);
        if (at === undefined) continue;
        const key = keptSet.has(row.origin) ? row.origin : 'Other';
        series[at][key] += row.items;
    }
    return { months, keys, rows: series, totals };
}

export interface CameraLane {
    camera: string;
    items: number;
    first: string;
    last: string;
    /** Pictures by month, "YYYY-MM". */
    months: Map<string, number>;
}

/** The cameras that took the most pictures, in the order they first appear. */
export function cameraLanes(rows: CameraMonth[], keep = 8): CameraLane[] {
    const lanes = new Map<string, CameraLane>();
    for (const row of rows) {
        let lane = lanes.get(row.camera);
        if (!lane) {
            lane = {
                camera: row.camera,
                items: 0,
                first: row.month,
                last: row.month,
                months: new Map(),
            };
            lanes.set(row.camera, lane);
        }
        lane.items += row.items;
        lane.months.set(row.month, (lane.months.get(row.month) ?? 0) + row.items);
        if (row.month < lane.first) lane.first = row.month;
        if (row.month > lane.last) lane.last = row.month;
    }
    return [...lanes.values()]
        .sort((a, b) => b.items - a.items || a.camera.localeCompare(b.camera))
        .slice(0, keep)
        .sort((a, b) => a.first.localeCompare(b.first) || b.items - a.items);
}

/**
 * The sample ranked by one score, highest first; the photos Photos did not
 * give that score come last, in time order.
 */
export function rankBy(sample: ScoredPhoto[], id: PhotoScoreId): ScoredPhoto[] {
    const scored = sample.filter((photo) => photo.scores[id] !== undefined);
    const unscored = sample.filter((photo) => photo.scores[id] === undefined);
    scored.sort((a, b) => b.scores[id]! - a.scores[id]! || a.date.localeCompare(b.date));
    return [...scored, ...unscored];
}

/** A month's place in a 366-day year, so that every ring of the calendar lines up. */
const MONTH_STARTS = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

/** The day's index in a leap year, 0 for 1 January to 365 for 31 December. */
export function dayOfLeapYear(date: string): number {
    const month = Number(date.slice(5, 7));
    const day = Number(date.slice(8, 10));
    return (MONTH_STARTS[month - 1] ?? 0) + day - 1;
}

/** The shares of a whole, as "12%"; "<1%" for a share that rounds to nothing. */
export function percent(share: number): string {
    if (!Number.isFinite(share) || share <= 0) return '0%';
    const value = Math.round(share * 100);
    return value === 0 ? '<1%' : `${value.toLocaleString()}%`;
}
