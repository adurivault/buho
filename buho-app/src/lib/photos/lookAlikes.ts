import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
import { centroids, closestGroups, closestPair, closestTo } from './resemblance';

/**
 * Who looks like whom, as Photos' faceprints have it: each person's faces
 * averaged into one direction, people ranked by how close theirs are, and for
 * each pair the two faces most alike — the moment one looked most like the
 * other. Computed on the prints less what all of them share (`centre`).
 */

/** A person to compare: Photos' grouping, with enough faces to average. */
export interface LookAlikePerson {
    personKey: string;
    name: string | null;
    /** Rows of their faces in the face list. */
    faces: number[];
}

export interface LookAlikeIndex {
    faces: PrintedFace[];
    vectors: Float32Array;
    d: number;
    people: LookAlikePerson[];
    centres: Float32Array;
    /** Rows of the faces Photos met only once. */
    strangers: number[];
}

/** How many faces of a person's must have a print for them to be compared. */
export const LOOKALIKE_MIN_FACES = 5;

export function indexLookAlikes(
    faces: PrintedFace[],
    vectors: Float32Array,
    min = LOOKALIKE_MIN_FACES
): LookAlikeIndex {
    const d = faces.length ? vectors.length / faces.length : 0;
    const byKey = new Map<string, LookAlikePerson>();
    const strangers: number[] = [];
    faces.forEach((face, row) => {
        if (!face.personKey || face.personFaces < 2) {
            strangers.push(row);
            return;
        }
        let person = byKey.get(face.personKey);
        if (!person) {
            person = { personKey: face.personKey, name: face.person, faces: [] };
            byKey.set(face.personKey, person);
        }
        person.faces.push(row);
    });
    const people = [...byKey.values()].filter((p) => p.faces.length >= min);
    const group = new Int32Array(faces.length).fill(-1);
    people.forEach((person, g) => person.faces.forEach((row) => (group[row] = g)));
    return {
        faces,
        vectors,
        d,
        people,
        centres: centroids(vectors, d, group, people.length),
        strangers,
    };
}

export interface LookAlike {
    person: LookAlikePerson;
    similarity: number;
    /** The two faces most alike: one of the person asked about, one of theirs. */
    mine: PrintedFace;
    theirs: PrintedFace;
}

/**
 * The people who look most like `personKey`, most alike first — named
 * people only: someone nobody named who looks very much like someone is, as
 * often as not, the same person, whom Photos never merged.
 */
export function lookAlikesOf(index: LookAlikeIndex, personKey: string, count = 4): LookAlike[] {
    const of = index.people.findIndex((p) => p.personKey === personKey);
    if (of < 0) return [];
    const me = index.people[of];
    const named = (g: number) => index.people[g].name != null;
    return closestGroups(index.centres, index.d, of, count, named).flatMap(
        ({ group, similarity }) => {
            const them = index.people[group];
            const pair = closestPair(index.vectors, index.d, me.faces, them.faces);
            return pair
                ? [
                      {
                          person: them,
                          similarity,
                          mine: index.faces[pair.a],
                          theirs: index.faces[pair.b],
                      },
                  ]
                : [];
        }
    );
}

/** Of the faces Photos met only once, the one most like `personKey`. */
export function strangerTwin(
    index: LookAlikeIndex,
    personKey: string
): { face: PrintedFace; similarity: number } | null {
    const of = index.people.findIndex((p) => p.personKey === personKey);
    if (of < 0 || !index.strangers.length) return null;
    const centre = index.centres.slice(of * index.d, (of + 1) * index.d);
    const found = closestTo(index.vectors, index.d, centre, index.strangers);
    return found ? { face: index.faces[found.index], similarity: found.similarity } : null;
}

export interface Twins {
    a: LookAlikePerson;
    b: LookAlikePerson;
    similarity: number;
    faceA: PrintedFace;
    faceB: PrintedFace;
}

/** The pairs of named people who look most alike in the whole library. */
export function libraryTwins(index: LookAlikeIndex, count = 4): Twins[] {
    const pairs: { a: number; b: number; similarity: number }[] = [];
    const { people, centres, d } = index;
    for (let a = 0; a < people.length; a++) {
        if (people[a].name == null) continue;
        for (let b = a + 1; b < people.length; b++) {
            if (people[b].name == null) continue;
            let similarity = 0;
            for (let k = 0; k < d; k++) similarity += centres[a * d + k] * centres[b * d + k];
            pairs.push({ a, b, similarity });
        }
    }
    return pairs
        .sort((x, y) => y.similarity - x.similarity)
        .slice(0, Math.max(0, count))
        .flatMap(({ a, b, similarity }) => {
            const pair = closestPair(index.vectors, d, people[a].faces, people[b].faces);
            return pair
                ? [
                      {
                          a: people[a],
                          b: people[b],
                          similarity,
                          faceA: index.faces[pair.a],
                          faceB: index.faces[pair.b],
                      },
                  ]
                : [];
        });
}
