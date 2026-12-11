import type { FlipFace, FrameFace } from '#lib/data/queries/photosQueries.ts';
import { FACE_ATTRIBUTES, type FaceAttributeId } from '#lib/types/photos.ts';

/**
 * What the faces page derives from one group's faces: the guesses laid out
 * as tracks, the people who shared a frame with them, and where each face
 * sits on the wall. Shown, never read into: a track is the codes Photos
 * stored, face by face, whatever they say.
 */

/**
 * The smallest face the flipbook keeps, as a share of the picture's longer
 * side: about 70 pixels across in a 1,000-pixel preview. Smaller ones blur
 * once enlarged, and a flipbook is about watching the face.
 */
export const MIN_FLIP_SIZE = 0.07;

/**
 * The guesses shown as tracks, in their order. The flags that repeat a code
 * (smiling, each eye closed) are left out: the smile and eyes codes already
 * say it, face by face.
 */
export const TRACK_ATTRIBUTES: FaceAttributeId[] = [
    'age',
    'gender',
    'smile',
    'expression',
    'eyes',
    'gaze',
    'pose',
    'glasses',
    'facial_hair',
    'face_mask',
    'headgear',
    'hair_color',
    'hair_type',
    'bald',
    'eye_makeup',
    'lip_makeup',
    'skin_tone',
    'ethnicity',
];

const FLAGS = new Set<FaceAttributeId>(
    FACE_ATTRIBUTES.filter((a) => 'flag' in a).map(({ id }) => id)
);

export const isFlag = (attribute: FaceAttributeId): boolean => FLAGS.has(attribute);

/**
 * The categorical slot a code is painted in, the same for everyone: age code
 * 3 is one colour on every person's track, so two people can be compared at a
 * glance. A flag's "no" has no slot — it is the neutral.
 */
export function codeSlot(attribute: FaceAttributeId, code: number): number | null {
    if (isFlag(attribute)) return code ? 1 : null;
    return Math.max(0, code - 1);
}

/** One of Photos' guesses, face by face. */
export interface GuessTrack {
    attribute: FaceAttributeId;
    /** Every code it gave these faces, in order. */
    codes: number[];
    /** The code for each face, by index; null where it guessed nothing. */
    values: (number | null)[];
}

/** A track for each guess Photos made about at least one of the faces. */
export function guessTracks(faces: FlipFace[]): GuessTrack[] {
    const tracks: GuessTrack[] = [];
    for (const attribute of TRACK_ATTRIBUTES) {
        const values = faces.map((face) => face.attributes[attribute] ?? null);
        const codes = [...new Set(values.filter((v): v is number => v != null))].sort(
            (a, b) => a - b
        );
        // A flag that never fired says nothing a viewer could see.
        if (!codes.length || (isFlag(attribute) && !codes.some((code) => code > 0))) continue;
        tracks.push({ attribute, codes, values });
    }
    return tracks;
}

/** Someone who shared a frame with the faces, and in which of them. */
export interface Companion {
    personKey: string;
    name: string | null;
    /** How many of the faces they appear beside. */
    together: number;
    /** By face index: whether they are in that face's photo. */
    present: boolean[];
    /** One of their faces, in the first photo they share. */
    face: FrameFace;
}

/**
 * The people most often in the same photo as the faces, most often first.
 * Someone Photos met only once is no companion: they are a passer-by in one
 * picture, and there are thousands.
 */
export function companions(
    faces: FlipFace[],
    frames: Map<string, FrameFace[]>,
    limit = 6
): Companion[] {
    const byKey = new Map<string, Companion>();
    faces.forEach((face, index) => {
        const seen = new Set<string>();
        for (const other of frames.get(face.asset) ?? []) {
            const key = other.personKey;
            if (other.uuid === face.uuid || !key || key === face.personKey) continue;
            if (other.personFaces < 2 || seen.has(key)) continue;
            seen.add(key);
            let companion = byKey.get(key);
            if (!companion) {
                companion = {
                    personKey: key,
                    name: other.person,
                    together: 0,
                    present: new Array<boolean>(faces.length).fill(false),
                    face: other,
                };
                byKey.set(key, companion);
            }
            companion.together += 1;
            companion.present[index] = true;
        }
    });
    return [...byKey.values()]
        .sort((a, b) => b.together - a.together || a.personKey.localeCompare(b.personKey))
        .slice(0, Math.max(0, limit));
}

/** How many faces each face's photo holds, by face index. */
export function faceCounts(faces: FlipFace[], frames: Map<string, FrameFace[]>): number[] {
    return faces.map((face) => Math.max(1, frames.get(face.asset)?.length ?? 1));
}

/** The first face of each year, to mark the years under tracks laid out face by face. */
export function yearTicks(faces: Pick<FlipFace, 'taken'>[]): { index: number; year: number }[] {
    const ticks: { index: number; year: number }[] = [];
    let last = NaN;
    faces.forEach((face, index) => {
        const year = Number(face.taken.slice(0, 4));
        if (year !== last) ticks.push({ index, year });
        last = year;
    });
    return ticks;
}

/** The face under `x` on a track `width` wide holding `count` faces side by side. */
export function indexAt(x: number, width: number, count: number): number {
    if (count <= 0 || width <= 0) return 0;
    return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

/**
 * Which way Photos' roll turns a face, once drawn on a canvas: measured in the
 * picture's own frame, whose vertical axis points up, so it turns the other
 * way on a screen whose axis points down.
 */
export const ROLL_SIGN = -1;

/**
 * How to draw a face so that every face of the flipbook lands in the same
 * place: its centre at the middle of a square `out` pixels wide, `fill` of it
 * across, and its head levelled. Drawn as translate(out/2, out/2), rotate
 * `angle`, scale `scale`, then the image at (-x, -y).
 */
export interface Alignment {
    /** The face's centre in the image, in pixels from the top left. */
    x: number;
    y: number;
    angle: number;
    scale: number;
}

export function alignFace(
    face: Pick<FlipFace, 'centerX' | 'centerY' | 'size' | 'roll'>,
    width: number,
    height: number,
    out: number,
    fill = 0.42
): Alignment {
    const diameter = Math.max(1e-6, face.size * Math.max(width, height));
    return {
        x: face.centerX * width,
        y: (1 - face.centerY) * height,
        // Turned back by the tilt it has on screen.
        angle: -ROLL_SIGN * (face.roll ?? 0),
        scale: (out * fill) / diameter,
    };
}

// --- The wall -------------------------------------------------------------------

export type WallBucket = 'year' | 'quarter' | 'month';

export interface WallToken {
    /** The face's index in the list laid out. */
    index: number;
    x: number;
    y: number;
}

export interface WallBar {
    label: string;
    /** Left edge and width of its column. */
    x: number;
    width: number;
    count: number;
}

export interface WallLayout {
    bucket: WallBucket;
    /** Each token's side, the gap between tokens included. */
    size: number;
    tokens: WallToken[];
    bars: WallBar[];
}

const bucketOf = (taken: string, bucket: WallBucket): number => {
    const year = Number(taken.slice(0, 4));
    const month = Number(taken.slice(5, 7)) - 1;
    if (bucket === 'year') return year;
    if (bucket === 'quarter') return year * 4 + Math.floor(month / 3);
    return year * 12 + month;
};

const bucketLabel = (value: number, bucket: WallBucket): string | null => {
    if (bucket === 'year') return String(value);
    const perYear = bucket === 'quarter' ? 4 : 12;
    return value % perYear === 0 ? String(value / perYear) : null;
};

/** The largest token side at which every column fits `height`, or 0. */
function fitSize(counts: number[], columnWidth: number, height: number, maxSize: number): number {
    const largest = Math.max(1, ...counts);
    for (let size = Math.floor(Math.min(maxSize, columnWidth, height)); size >= 2; size--) {
        const perRow = Math.floor(columnWidth / size);
        if (perRow < 1) continue;
        if (Math.ceil(largest / perRow) * size <= height) return size;
    }
    return 0;
}

/**
 * Faces as a histogram made of faces: a column per year, quarter or month
 * from the first face to the last, empty ones included, each column stacked
 * from the bottom with that period's faces, several abreast where it needs
 * to be. Of the three periods, the one that lets the faces be largest wins,
 * the finer one on a tie. Faces must come in the order they were taken.
 */
export function wallLayout(
    faces: Pick<FlipFace, 'taken'>[],
    width: number,
    height: number,
    maxSize = 40
): WallLayout {
    const empty: WallLayout = { bucket: 'year', size: 0, tokens: [], bars: [] };
    if (!faces.length || width <= 0 || height <= 0) return empty;
    let best: { bucket: WallBucket; size: number; first: number; columns: number } | null = null;
    for (const bucket of ['month', 'quarter', 'year'] as WallBucket[]) {
        const first = bucketOf(faces[0].taken, bucket);
        const columns = bucketOf(faces[faces.length - 1].taken, bucket) - first + 1;
        const counts = new Array<number>(columns).fill(0);
        for (const face of faces) counts[bucketOf(face.taken, bucket) - first] += 1;
        const size = fitSize(counts, width / columns, height, maxSize);
        if (!best || size > best.size) best = { bucket, size, first, columns };
    }
    if (!best || best.size === 0) return empty;

    const { bucket, size, first, columns } = best;
    const columnWidth = width / columns;
    const perRow = Math.max(1, Math.floor(columnWidth / size));
    const counts = new Array<number>(columns).fill(0);
    const tokens: WallToken[] = faces.map((face, index) => {
        const column = bucketOf(face.taken, bucket) - first;
        const slot = counts[column]++;
        const inset = (columnWidth - perRow * size) / 2;
        return {
            index,
            x: column * columnWidth + inset + (slot % perRow) * size,
            y: height - (Math.floor(slot / perRow) + 1) * size,
        };
    });
    const bars: WallBar[] = counts.map((count, column) => ({
        label: bucketLabel(first + column, bucket) ?? '',
        x: column * columnWidth,
        width: columnWidth,
        count,
    }));
    return { bucket, size, tokens, bars };
}

/** The token under a point, if any. */
export function tokenAt(layout: WallLayout, x: number, y: number): WallToken | null {
    for (const token of layout.tokens) {
        if (
            x >= token.x &&
            x < token.x + layout.size &&
            y >= token.y &&
            y < token.y + layout.size
        ) {
            return token;
        }
    }
    return null;
}
