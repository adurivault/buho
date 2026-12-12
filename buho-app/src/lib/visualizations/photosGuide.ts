import type {
    FaceCard,
    GuessCount,
    ScoredPhoto,
    StoredPhotoRow,
} from '#lib/data/queries/photosGuideQueries.ts';
import { ATTRIBUTE_LABELS, codeLabel } from '#lib/photos/faces.ts';
import {
    FACE_ATTRIBUTES,
    type FaceAttributeId,
    type PhotoScoreId,
    type PhotoSubtype,
} from '#lib/types/photos.ts';
import type { JsonTone, RecordLine } from './jsonListing';

/**
 * What the photos guide prints and draws, worked out from rows: one picture
 * and one face put back into the library's columns, each value marked as
 * shown in the Photos app or hidden from it, and the counts of the app's
 * guesses about faces.
 *
 * Nothing here reads the page or the database, so every rule is tested on
 * invented rows.
 */

/** Seconds from the Unix epoch to Core Data's, 2001-01-01T00:00:00Z. */
export const CORE_DATA_EPOCH = 978_307_200;

/** The app's code for each kind of shot, `ZKINDSUBTYPE`; 0 is a plain photo or video. */
export const SUBTYPE_CODES: Record<PhotoSubtype, number> = {
    panorama: 1,
    live: 2,
    screenshot: 10,
    'slow-mo': 101,
    'time-lapse': 102,
    'screen-recording': 103,
};

/** The marks beside a value: whether the Photos app shows it, whether this guide reads it. */
export const SHOWN = { badge: 'Shown', badgeTone: 'muted' } as const;
export const HIDDEN = { badge: 'Hidden', badgeTone: 'accent' } as const;
const READ = { badge: 'Read', badgeTone: 'accent' } as const;
const NOT_READ = { badge: 'Not read', badgeTone: 'muted', muted: true } as const;

/** The UTC instant of a local wall-clock time taken at `offsetMinutes` from UTC, in ms. */
export function instantOf(timestamp: string, offsetMinutes: number | null): number {
    const local = Date.parse(`${timestamp.slice(0, 19).replace(' ', 'T')}Z`);
    return local - (offsetMinutes ?? 0) * 60_000;
}

/** `ZDATECREATED` for a picture taken then and there: seconds since 2001 began, in UTC. */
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

/** "+02:00", "−05:30". */
export function offsetLabel(offsetMinutes: number): string {
    const sign = offsetMinutes < 0 ? '−' : '+';
    const abs = Math.abs(offsetMinutes);
    return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** An instant as "2023-07-14 16:42 UTC": the same in every locale, like the row itself. */
export function utcMoment(instantMs: number): string {
    return `${new Date(instantMs).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** A score at four decimals, which is all a reader can tell apart. */
const round4 = (value: number | undefined) =>
    value === undefined ? null : Math.round(value * 10_000) / 10_000;

/** A coordinate at six decimals, about ten centimetres: the rest is noise. */
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/** A column and its value, one level into its table. */
function column(
    key: string,
    value: string | number | boolean | null | undefined,
    note?: string,
    mark?: typeof SHOWN | typeof HIDDEN
): RecordLine {
    return { indent: 1, key, ...sqlScalar(value), note, ...mark };
}

/** A table's name, over its columns. */
const table = (name: string, note: string): RecordLine => ({ value: name, tone: 'plain', note });

/**
 * One picture as `Photos.sqlite` holds it, in the columns this guide reads:
 * its row in `ZASSET`, in the two tables beside it, and its rows of faces.
 * Each value says whether the Photos app shows it.
 *
 * Rebuilt from what was stored, so it is in the file's own units: the date
 * in seconds from 2001, the time zone in seconds, −180 for no place.
 */
export function assetListing(row: StoredPhotoRow): RecordLine[] {
    const created = coreDataSeconds(row.timestamp, row.utcOffsetMinutes);
    const instant = (created + CORE_DATA_EPOCH) * 1000;
    const offset = row.utcOffsetMinutes;
    const located = row.lat != null && row.lon != null;
    const lines: RecordLine[] = [
        table('ZASSET', 'One row per picture or video'),
        column('ZDATECREATED', created, `${utcMoment(instant)}, in seconds from 2001`, SHOWN),
        column(
            'ZLATITUDE',
            located ? round6(row.lat!) : -180,
            located ? 'Where it was taken' : '−180 means no place was recorded',
            SHOWN
        ),
        column('ZLONGITUDE', located ? round6(row.lon!) : -180),
        column('ZFAVORITE', row.favorite, '1 for a favourite (the heart)', SHOWN),
        column('ZKINDSUBTYPE', row.subtype ? SUBTYPE_CODES[row.subtype] : 0, kindNote(row)),
        column(
            'ZOVERALLAESTHETICSCORE',
            round4(row.scores.overall),
            'Overall score, 0 to 1',
            HIDDEN
        ),
        column('ZCURATIONSCORE', round4(row.scores.curation), 'Another score, 0 to 1', HIDDEN),

        table('ZADDITIONALASSETATTRIBUTES', 'More about the same picture'),
        column(
            'ZTIMEZONEOFFSET',
            offset == null ? null : offset * 60,
            offset == null
                ? 'No time zone recorded'
                : `Time zone: ${offsetLabel(offset)}, so ${utcMoment(instant + offset * 60_000).slice(11, 16)} there`
        ),
        column('ZVIEWCOUNT', row.views, 'View count', HIDDEN),
        column('ZSHARECOUNT', row.shares, 'Share count', HIDDEN),

        table('ZCOMPUTEDASSETATTRIBUTES', "The app's analysis of the picture"),
        column(
            'ZPLEASANTCOMPOSITIONSCORE',
            round4(row.scores.pleasant_composition),
            'Composition score, −1 to 1',
            HIDDEN
        ),
        column('ZFAILURESCORE', round4(row.scores.failure), 'Failure score, −1 to 1', HIDDEN),
        { indent: 1, value: '… and about twenty more scores', tone: 'plain', muted: true },

        table('ZDETECTEDFACE', 'One row per face'),
        {
            indent: 1,
            value:
                row.faces === 1 ? '1 row for this picture' : `${row.faces} rows for this picture`,
            tone: 'plain',
            note: row.faces > 0 ? 'Faces found, with guesses about each' : 'No face found',
            ...(row.faces > 0 ? HIDDEN : {}),
        },
    ];
    return lines;
}

function kindNote(row: StoredPhotoRow): string {
    switch (row.subtype) {
        case 'live':
            return '2: a Live Photo';
        case 'screenshot':
            return '10: a screenshot';
        case 'panorama':
            return '1: a panorama';
        case null:
            return row.kind === 'video' ? '0: a plain video' : '0: a plain photo';
        default:
            return `${SUBTYPE_CODES[row.subtype]}: a special kind of video`;
    }
}

/** An invented picture, for the row before a library is dropped. */
export const EXAMPLE_PHOTO: StoredPhotoRow = {
    uuid: '6F1C2A9E-3B47-4D8E-9A15-0C7E5B2D8F40',
    timestamp: '2023-07-14 18:42:07',
    utcOffsetMinutes: 120,
    kind: 'photo',
    subtype: 'live',
    lat: null,
    lon: null,
    favorite: true,
    views: 7,
    shares: 1,
    faces: 2,
    scores: { overall: 0.6831, curation: 0.5, pleasant_composition: 0.4127, failure: -0.8713 },
};

/** The library folder, cut down to what this guide reads and what it does not. */
export const LIBRARY_LINES: RecordLine[] = [
    { value: 'Photos Library.photoslibrary/', tone: 'plain', note: 'Your library' },
    {
        indent: 1,
        value: 'database/Photos.sqlite',
        tone: 'string',
        note: 'The database',
        ...READ,
    },
    {
        indent: 1,
        value: 'database/Photos.sqlite-wal',
        tone: 'string',
        note: 'Its latest changes',
        ...READ,
    },
    {
        indent: 1,
        value: 'resources/derivatives/',
        tone: 'string',
        note: 'Small copies of the pictures',
        ...READ,
    },
    {
        indent: 1,
        value: 'originals/',
        tone: 'plain',
        note: 'The pictures at full size',
        ...NOT_READ,
    },
    {
        indent: 1,
        value: '…',
        tone: 'plain',
        note: 'Search index, caches, shared albums',
        ...NOT_READ,
    },
];

/** The guesses a face's row prints, in this order; the others are counted after them. */
const FACE_LISTED: FaceAttributeId[] = [
    'age',
    'gender',
    'smile',
    'eyes',
    'glasses',
    'facial_hair',
    'skin_tone',
    'ethnicity',
];

const COLUMN_OF = new Map<FaceAttributeId, string>(FACE_ATTRIBUTES.map((a) => [a.id, a.column]));

/** "Age: adult", or "Skin tone: code 3" where no word is known for the code. */
export function guessWords(attribute: FaceAttributeId, code: number): string {
    const word = codeLabel(attribute, code);
    return `${ATTRIBUTE_LABELS[attribute]}: ${word ? word.toLowerCase() : `code ${code}`}`;
}

/**
 * One face as `ZDETECTEDFACE` holds it: where it is in the picture, then the
 * app's guesses about the person, each code with its word where one is known.
 */
export function faceListing(face: FaceCard): RecordLine[] {
    const listed = FACE_LISTED.filter((id) => face.attributes[id] != null);
    const more = Object.keys(face.attributes).length - listed.length;
    const lines: RecordLine[] = [
        table('ZDETECTEDFACE', 'One row per face'),
        column('ZCENTERX', round4(face.centerX), 'Position across the picture, 0 to 1'),
        column('ZCENTERY', round4(face.centerY), 'Position up the picture, 0 to 1'),
        column('ZSIZE', round4(face.size), "Size, as a share of the picture's longer side"),
        ...listed.map((id) =>
            column(
                COLUMN_OF.get(id)!,
                face.attributes[id]!,
                guessWords(id, face.attributes[id]!),
                HIDDEN
            )
        ),
    ];
    if (more > 0) {
        lines.push({
            indent: 1,
            value: `… and ${more} more ${more === 1 ? 'guess' : 'guesses'}`,
            tone: 'plain',
            muted: true,
        });
    }
    return lines;
}

/** The guesses the census shows, in this order. */
export const CENSUS_ATTRIBUTES: FaceAttributeId[] = [
    'age',
    'gender',
    'smile',
    'eyes',
    'glasses',
    'facial_hair',
    'headgear',
    'face_mask',
    'expression',
    'hair_color',
    'skin_tone',
    'ethnicity',
];

export interface CensusSegment {
    code: number;
    /** The code's word, or "Code 3". */
    word: string;
    faces: number;
    share: number;
}

export interface CensusRow {
    attribute: FaceAttributeId;
    label: string;
    /** Faces that got a guess for it. */
    faces: number;
    /** By code, in code order. */
    segments: CensusSegment[];
}

/** The counts of each guess, one row per attribute, in the census's order. */
export function censusRows(counts: GuessCount[]): CensusRow[] {
    const rows: CensusRow[] = [];
    for (const attribute of CENSUS_ATTRIBUTES) {
        const own = counts
            .filter((count) => count.attribute === attribute && count.faces > 0)
            .sort((a, b) => a.code - b.code);
        const faces = own.reduce((sum, count) => sum + count.faces, 0);
        if (faces === 0) continue;
        const words = own.map((count) => codeLabel(attribute, count.code));
        rows.push({
            attribute,
            label: ATTRIBUTE_LABELS[attribute],
            faces,
            segments: own.map((count, i) => {
                const word = words[i];
                // Two codes can share a word (two codes are both read as a baby or
                // toddler): the code then tells them apart.
                const shared = word !== null && words.filter((other) => other === word).length > 1;
                return {
                    code: count.code,
                    word:
                        word === null
                            ? `Code ${count.code}`
                            : shared
                              ? `${word} (${count.code})`
                              : word,
                    faces: count.faces,
                    share: count.faces / faces,
                };
            }),
        });
    }
    return rows;
}

/**
 * The sample sorted by one score, highest first; the photos the app did not
 * give that score come last, in time order.
 */
export function rankBy(sample: ScoredPhoto[], id: PhotoScoreId): ScoredPhoto[] {
    const scored = sample.filter((photo) => photo.scores[id] !== undefined);
    const unscored = sample.filter((photo) => photo.scores[id] === undefined);
    scored.sort((a, b) => b.scores[id]! - a.scores[id]! || a.date.localeCompare(b.date));
    return [...scored, ...unscored];
}

/** A share as "12%"; "<1%" for one that rounds to nothing. */
export function percent(share: number): string {
    if (!Number.isFinite(share) || share <= 0) return '0%';
    const value = Math.round(share * 100);
    return value === 0 ? '<1%' : `${value.toLocaleString()}%`;
}

/** "1st", "2nd", "23rd": a rank, in English like the rest of the page. */
export function ordinal(n: number): string {
    const tens = n % 100;
    const suffix =
        tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
    return `${n.toLocaleString()}${suffix}`;
}
