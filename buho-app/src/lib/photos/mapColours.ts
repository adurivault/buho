import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
import type { FaceAttributeId } from '#lib/types/photos.ts';
import { codeText } from './faces';

/**
 * What the map of resemblance can be coloured by: who the face is, one of
 * Photos' guesses about it, which way the head is turned, when it was taken
 * or with what. Each says, for a face, its colour — or null for the neutral
 * grey of faces the colouring says nothing about — and what each colour means.
 */

export type MapColouring =
    'person' | 'gender' | 'age' | 'smile' | 'glasses' | 'facial_hair' | 'turn' | 'date' | 'camera';

export const COLOURINGS: { id: MapColouring; label: string }[] = [
    { id: 'person', label: 'Person' },
    { id: 'gender', label: 'Gender' },
    { id: 'age', label: 'Age' },
    { id: 'smile', label: 'Smile' },
    { id: 'glasses', label: 'Glasses' },
    { id: 'facial_hair', label: 'Facial hair' },
    { id: 'turn', label: 'Head turn' },
    { id: 'date', label: 'Date' },
    { id: 'camera', label: 'Camera' },
];

/** The colours a colouring is drawn in, from the app's palette, for the current theme. */
export interface Palette {
    /** A hue of the categorical palette, by slot. */
    categorical: (slot: number) => string;
    /** The palette stretched to fifteen hues, for people. */
    wide: (slot: number) => string;
    /** A ramp from one end (0) to the other (1), young to old, first to last. */
    ramp: (t: number) => string;
    /** A mix of two colours, 0 the first, 1 the second. */
    mix: (from: string, to: string, t: number) => string;
    neutral: string;
    /** For the person picked when they are not among the people in colour. */
    highlight: string;
}

export interface Colouring {
    colourOf: (face: PrintedFace) => string | null;
    legend: { label: string; colour: string }[];
    /** For a colouring along a ramp: its colours, and where its ticks fall, 0 to 1. */
    scale?: { colours: string[]; ticks: { label: string; at: number }[] };
    /** Whether the values are Photos' guesses, to say so. */
    guessed: boolean;
}

/** People shown in colour on the map: the ones met most. */
export const MAP_PEOPLE = 12;
/** Cameras shown in colour: the ones that took most faces. */
export const MAP_CAMERAS = 8;

const firstName = (name: string | null) => name?.split(/\s+/)[0] ?? 'Not named';
const time = (taken: string) => new Date(`${taken.replace(' ', 'T')}Z`).getTime();

/**
 * Where two codes share a word ("Baby or toddler" is age 1 and 2), each says
 * its code too, so no two items of a legend read the same.
 */
function distinct(legend: { label: string; colour: string; code?: number }[]) {
    const seen = new Map<string, number>();
    for (const item of legend) seen.set(item.label, (seen.get(item.label) ?? 0) + 1);
    return legend.map(({ label, colour, code }) => ({
        label: (seen.get(label) ?? 0) > 1 && code != null ? `${label} (${code})` : label,
        colour,
    }));
}

/** Codes coloured by a hue each, in the order of the codes; the ones in `none` stay neutral. */
function byCode(
    faces: PrintedFace[],
    attribute: FaceAttributeId,
    palette: Palette,
    slots: Record<number, number>,
    none: number[] = []
): Colouring {
    const present = new Set(faces.map((f) => f.attributes[attribute]).filter((c) => c != null));
    const colourOf = (face: PrintedFace) => {
        const code = face.attributes[attribute];
        if (code == null || none.includes(code) || !(code in slots)) return null;
        return palette.categorical(slots[code]);
    };
    const legend: { label: string; colour: string; code: number }[] = Object.keys(slots)
        .map(Number)
        .filter((code) => present.has(code))
        .map((code) => ({
            label: codeText(attribute, code),
            colour: palette.categorical(slots[code]),
            code,
        }));
    for (const code of none) {
        if (present.has(code)) {
            legend.push({ label: codeText(attribute, code), colour: palette.neutral, code });
        }
    }
    return { colourOf, legend: distinct(legend), guessed: true };
}

/** The most frequent values, most frequent first, ties by name. */
function mostFrequent(values: (string | null)[], count: number): string[] {
    const tally = new Map<string, number>();
    for (const value of values) if (value) tally.set(value, (tally.get(value) ?? 0) + 1);
    return [...tally]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, count)
        .map(([value]) => value);
}

export function mapColouring(
    mode: MapColouring,
    faces: PrintedFace[],
    palette: Palette,
    /** The person picked, given a colour even when not among those met most. */
    selected: string | null = null
): Colouring {
    switch (mode) {
        case 'person': {
            const counts = new Map<string, { name: string | null; n: number }>();
            for (const face of faces) {
                if (!face.personKey || face.personFaces < 2) continue;
                const entry = counts.get(face.personKey) ?? { name: face.person, n: 0 };
                entry.n += 1;
                counts.set(face.personKey, entry);
            }
            const top = [...counts]
                .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
                .slice(0, MAP_PEOPLE);
            const colours = new Map(top.map(([key], i) => [key, palette.wide(i)]));
            const legend = top.map(([, { name }], i) => ({
                label: firstName(name),
                colour: palette.wide(i),
            }));
            if (selected && !colours.has(selected) && counts.has(selected)) {
                colours.set(selected, palette.highlight);
                legend.push({
                    label: firstName(counts.get(selected)!.name),
                    colour: palette.highlight,
                });
            }
            return {
                colourOf: (face) => (face.personKey ? (colours.get(face.personKey) ?? null) : null),
                legend,
                guessed: false,
            };
        }
        case 'gender':
            return byCode(faces, 'gender', palette, { 1: 0, 2: 1 });
        case 'smile':
            return byCode(faces, 'smile', palette, { 2: 3 }, [1]);
        case 'glasses':
            return byCode(faces, 'glasses', palette, { 1: 0, 2: 6 }, [3]);
        case 'facial_hair':
            return byCode(faces, 'facial_hair', palette, { 2: 1, 3: 4, 5: 5 }, [1]);
        case 'age': {
            const codes = [...new Set(faces.map((f) => f.attributes.age).filter((c) => c != null))]
                .map(Number)
                .sort((a, b) => a - b);
            const at = (code: number) =>
                palette.ramp(codes.length > 1 ? codes.indexOf(code) / (codes.length - 1) : 1);
            return {
                colourOf: (face) => (face.attributes.age == null ? null : at(face.attributes.age)),
                legend: distinct(
                    codes.map((code) => ({ label: codeText('age', code), colour: at(code), code }))
                ),
                guessed: true,
            };
        }
        case 'turn': {
            // Facing left in one hue, right in another, straight on in neither.
            const left = palette.categorical(0);
            const right = palette.categorical(1);
            const reach = 0.8;
            return {
                colourOf: (face) => {
                    if (face.yaw == null) return null;
                    const t = Math.max(-1, Math.min(1, face.yaw / reach));
                    return t < 0
                        ? palette.mix(palette.neutral, left, -t)
                        : palette.mix(palette.neutral, right, t);
                },
                legend: [
                    { label: 'Facing left', colour: left },
                    { label: 'The camera', colour: palette.neutral },
                    { label: 'Facing right', colour: right },
                ],
                guessed: false,
            };
        }
        case 'date': {
            // The moment each photo was taken along the ramp, not just its year.
            const times = faces.map((f) => time(f.taken)).filter(Number.isFinite);
            if (!times.length) return { colourOf: () => null, legend: [], guessed: false };
            const first = Math.min(...times);
            const last = Math.max(...times);
            const share = (t: number) => (last > first ? (t - first) / (last - first) : 1);
            const firstYear = new Date(first).getUTCFullYear();
            const lastYear = new Date(last).getUTCFullYear();
            const step = Math.max(1, Math.ceil((lastYear - firstYear + 1) / 6));
            const ticks: { label: string; at: number }[] = [];
            for (let year = firstYear + 1; year <= lastYear; year += step) {
                ticks.push({ label: String(year), at: share(Date.UTC(year, 0, 1)) });
            }
            return {
                colourOf: (face) => {
                    const t = time(face.taken);
                    return Number.isFinite(t) ? palette.ramp(share(t)) : null;
                },
                legend: [],
                scale: { colours: [0, 0.25, 0.5, 0.75, 1].map(palette.ramp), ticks },
                guessed: false,
            };
        }
        case 'camera': {
            const top = mostFrequent(
                faces.map((f) => f.camera),
                MAP_CAMERAS
            );
            const slot = new Map(top.map((camera, i) => [camera, i]));
            const legend = top.map((camera, i) => ({
                label: camera,
                colour: palette.categorical(i),
            }));
            if (faces.some((f) => !f.camera || !slot.has(f.camera))) {
                legend.push({ label: 'Other or unknown', colour: palette.neutral });
            }
            return {
                colourOf: (face) =>
                    face.camera && slot.has(face.camera)
                        ? palette.categorical(slot.get(face.camera)!)
                        : null,
                legend,
                guessed: false,
            };
        }
    }
}
