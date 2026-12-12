import type { FlipFace, PersonTraitId, PersonTraits } from '#lib/data/queries/photosQueries.ts';

/**
 * What a face can be ordered and placed by, and what a person can be ranked
 * by — each said as Photos measured or guessed it, nothing read into it.
 */

// --- One face ---------------------------------------------------------------------

export type MeasureId = 'turn' | 'tilt' | 'size' | 'quality' | 'blur' | 'across' | 'up' | 'date';

export interface FaceMeasure {
    id: MeasureId;
    label: string;
    /** Its name on a chip. */
    short: string;
    /** The words for its two ends, lowest first. */
    low: string;
    high: string;
    /** Whether its middle is a zero worth marking: facing the camera, head level. */
    signed: boolean;
    get: (face: FlipFace) => number | null;
    /** A value in words, for a hover or an axis's ends. */
    format: (value: number) => string;
    hint: string;
}

const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);
const percent = (share: number) => `${Math.round(share * 100).toLocaleString()}%`;
const time = (taken: string) => new Date(taken.replace(' ', 'T')).getTime();

/**
 * A turn or a lean, as seen in the picture: negative to the left, positive to
 * the right. Photos says neither which way its angles go; read off a real
 * library's faces, a negative yaw faces the picture's left, and a positive
 * roll leans the head's top to the left — so the lean is its roll reversed.
 */
const side = (value: number) => {
    const d = degrees(value);
    if (d === 0) return '0°';
    return `${Math.abs(d).toLocaleString()}° ${d > 0 ? 'right' : 'left'}`;
};

export const FACE_MEASURES: FaceMeasure[] = [
    {
        id: 'turn',
        short: 'Turn',
        label: 'Head turn',
        low: 'Facing left',
        high: 'Facing right',
        signed: true,
        get: (face) => face.yaw,
        format: side,
        hint: 'Which way, and how far, Photos measured the head turned from the camera, as seen in the picture',
    },
    {
        id: 'tilt',
        short: 'Tilt',
        label: 'Head tilt',
        low: 'Leaning left',
        high: 'Leaning right',
        signed: true,
        get: (face) => (face.roll == null ? null : -face.roll),
        format: side,
        hint: 'Which way, and how far, Photos measured the head leaning, as seen in the picture',
    },
    {
        id: 'size',
        short: 'Size',
        label: 'Face size',
        low: 'Far',
        high: 'Close',
        signed: false,
        get: (face) => face.size,
        format: (value) => `${percent(value)} of the picture across`,
        hint: 'How much of the picture the face takes up',
    },
    {
        id: 'quality',
        short: 'Quality',
        label: 'Capture quality',
        low: 'Poor',
        high: 'Good',
        signed: false,
        get: (face) => face.quality,
        format: (value) => value.toFixed(2),
        hint: 'How good a capture of a face Photos scored it, from 0 to 1',
    },
    {
        id: 'blur',
        short: 'Blur',
        label: 'Blur score',
        low: 'Lowest',
        high: 'Highest',
        signed: false,
        get: (face) => face.blur,
        format: (value) => value.toFixed(2),
        hint: 'The blur score Photos stored for the face, from 0 to 1',
    },
    {
        id: 'across',
        short: 'Across',
        label: 'Across the photo',
        low: 'Left edge',
        high: 'Right edge',
        signed: false,
        get: (face) => face.centerX,
        format: (value) => `${percent(value)} across`,
        hint: 'Where the face sits from the left of its photo to the right',
    },
    {
        id: 'up',
        short: 'Up',
        label: 'Up the photo',
        low: 'Bottom',
        high: 'Top',
        signed: false,
        get: (face) => face.centerY,
        format: (value) => `${percent(value)} up`,
        hint: 'Where the face sits from the bottom of its photo to the top',
    },
    {
        id: 'date',
        short: 'Date',
        label: 'Date',
        low: 'First',
        high: 'Last',
        signed: false,
        get: (face) => time(face.taken),
        format: (value) =>
            new Date(value).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
        hint: 'When the photo was taken',
    },
];

/** What the flipbook can be ordered by; the field takes every measure but the date. */
export const ORDERS: MeasureId[] = ['turn', 'tilt', 'size', 'quality', 'blur', 'date'];
export const AXES: MeasureId[] = ['turn', 'tilt', 'size', 'quality', 'blur', 'across', 'up'];

export const measureById = (id: MeasureId): FaceMeasure =>
    FACE_MEASURES.find((m) => m.id === id) ?? FACE_MEASURES[0];

/** The measures a library has at least `min` faces for. */
export function availableMeasures(faces: FlipFace[], min = 2): MeasureId[] {
    return FACE_MEASURES.filter(
        (m) => faces.reduce((n, face) => n + (m.get(face) == null ? 0 : 1), 0) >= min
    ).map((m) => m.id);
}

/**
 * The faces from the lowest value to the highest; those Photos did not
 * measure come last, in the order they were taken. Equal values keep their
 * order, so the result is the same every time.
 */
export function orderFaces(faces: FlipFace[], measure: FaceMeasure): FlipFace[] {
    const valued: { face: FlipFace; value: number; at: number }[] = [];
    const rest: FlipFace[] = [];
    faces.forEach((face, at) => {
        const value = measure.get(face);
        if (value == null || !Number.isFinite(value)) rest.push(face);
        else valued.push({ face, value, at });
    });
    valued.sort((a, b) => a.value - b.value || a.at - b.at);
    return [...valued.map((v) => v.face), ...rest];
}

// --- One person -----------------------------------------------------------------

export interface PersonTrait {
    id: PersonTraitId;
    label: string;
    /** The words for the left end of its row and the right one, whichever way its values run. */
    low: string;
    high: string;
    /** Whether the lowest value goes on the right: "faces the camera" is a small turn. */
    reversed: boolean;
    /** Guessed by Photos, face by face, or measured. */
    source: 'guessed' | 'measured';
    /** A person's value in words, with the faces it rests on. */
    describe: (value: number, faces: number) => string;
    /** The value alone, short, for a row's ends. */
    brief: (value: number) => string;
}

const ofFaces = (faces: number) => `${faces.toLocaleString()} ${faces === 1 ? 'face' : 'faces'}`;

export const TRAITS: PersonTrait[] = [
    {
        id: 'smile',
        brief: percent,
        label: 'Smiles',
        low: 'Never',
        high: 'Always',
        reversed: false,
        source: 'guessed',
        describe: (v, n) => `Smiling on ${percent(v)} of ${ofFaces(n)}, as Photos guessed`,
    },
    {
        id: 'camera',
        brief: (v) => `${degrees(v).toLocaleString()}°`,
        label: 'Faces the camera',
        low: 'Turns away',
        high: 'Faces it',
        reversed: true,
        source: 'measured',
        describe: (v, n) =>
            `Head turned ${degrees(v).toLocaleString()}° on a typical face, of ${ofFaces(n)}`,
    },
    {
        id: 'tilt',
        brief: (v) => `${degrees(v).toLocaleString()}°`,
        label: 'Tilts the head',
        low: 'Level',
        high: 'Tilted',
        reversed: false,
        source: 'measured',
        describe: (v, n) =>
            `Head tilted ${degrees(v).toLocaleString()}° on a typical face, of ${ofFaces(n)}`,
    },
    {
        id: 'close',
        brief: percent,
        label: 'Close to the lens',
        low: 'Far',
        high: 'Close',
        reversed: false,
        source: 'measured',
        describe: (v, n) => `Face ${percent(v)} of the picture across, typically, of ${ofFaces(n)}`,
    },
    {
        id: 'eyes',
        brief: percent,
        label: 'Eyes closed',
        low: 'Never',
        high: 'Often',
        reversed: false,
        source: 'guessed',
        describe: (v, n) => `Eyes closed on ${percent(v)} of ${ofFaces(n)}, as Photos guessed`,
    },
    {
        id: 'glasses',
        brief: percent,
        label: 'Glasses',
        low: 'Never',
        high: 'Always',
        reversed: false,
        source: 'guessed',
        describe: (v, n) =>
            `Glasses or sunglasses on ${percent(v)} of ${ofFaces(n)}, as Photos guessed`,
    },
    {
        id: 'covered',
        brief: percent,
        label: 'Face covered',
        low: 'Never',
        high: 'Often',
        reversed: false,
        source: 'guessed',
        describe: (v, n) =>
            `Face partly covered on ${percent(v)} of ${ofFaces(n)}, as Photos guessed`,
    },
    {
        id: 'age',
        brief: (v) => v.toFixed(1),
        label: 'Age, by Photos',
        low: 'Younger',
        high: 'Older',
        reversed: false,
        source: 'guessed',
        describe: (v, n) =>
            `Photos’ age code averages ${v.toFixed(1)} over ${ofFaces(n)} (1 a baby, 5 an adult)`,
    },
];

/** How many faces a person needs carrying a trait to be placed on its row. */
export const TRAIT_MIN_FACES = 5;

/** The people on a trait's row, with their value; those with too few faces left out. */
export function traitRow(
    people: PersonTraits[],
    trait: PersonTraitId,
    min = TRAIT_MIN_FACES
): { person: PersonTraits; value: number }[] {
    return people.flatMap((person) => {
        const found = person.traits[trait];
        return found && found.faces >= min ? [{ person, value: found.value }] : [];
    });
}

const firstName = (name: string | null) => name?.split(/\s+/)[0] ?? 'Not named';

/**
 * What the two ends of a trait's row say: the trait's word for that side,
 * and who sits furthest out on it, with their value — whichever way the
 * row's values run.
 */
export function rowEnds(
    trait: PersonTrait,
    placed: { person: PersonTraits; value: number; x: number }[]
): [string, string] {
    if (!placed.length) return [trait.low, trait.high];
    let left = placed[0];
    let right = placed[0];
    for (const p of placed) {
        if (p.x < left.x) left = p;
        if (p.x > right.x) right = p;
    }
    return [
        `${trait.low} · ${firstName(left.person.name)} ${trait.brief(left.value)}`,
        `${firstName(right.person.name)} ${trait.brief(right.value)} · ${trait.high}`,
    ];
}

// --- A swarm of faces -------------------------------------------------------------

/**
 * Discs of radius `radius`, each as near as it can get to its own `x`, laid
 * in a band `height` tall: each, from left to right, on the middle line if
 * it is free, else touching a disc already there, as near the middle as
 * there is room. One that finds no room goes where it overlaps least.
 * Returns each disc's centre `y`, from the top of the band.
 */
export function swarm(xs: number[], radius: number, height: number): number[] {
    const middle = height / 2;
    const top = Math.min(middle, radius);
    const bottom = Math.max(middle, height - radius);
    const diameter = radius * 2;
    const placed: { x: number; y: number }[] = [];
    const ys = new Array<number>(xs.length).fill(middle);
    const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x || a.i - b.i);
    for (const { x, i } of order) {
        const near = placed.filter((p) => Math.abs(p.x - x) < diameter);
        const overlap = (y: number) =>
            near.reduce((sum, p) => sum + Math.max(0, diameter - Math.hypot(p.x - x, p.y - y)), 0);
        const candidates = [middle, top, bottom];
        for (const p of near) {
            const dy = Math.sqrt(diameter ** 2 - (p.x - x) ** 2) + 1e-6;
            candidates.push(p.y - dy, p.y + dy);
        }
        let best = middle;
        let bestOverlap = Infinity;
        for (const y of candidates) {
            if (y < top - 1e-9 || y > bottom + 1e-9) continue;
            const o = overlap(y);
            const better =
                o < bestOverlap - 1e-6 ||
                (Math.abs(o - bestOverlap) <= 1e-6 &&
                    Math.abs(y - middle) < Math.abs(best - middle));
            if (better) {
                best = y;
                bestOverlap = o;
            }
        }
        ys[i] = best;
        placed.push({ x, y: best });
    }
    return ys;
}
