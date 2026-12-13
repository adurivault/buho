import { describe, expect, it } from 'vitest';
import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
import { indexLookAlikes, libraryTwins, lookAlikesOf, strangerTwin } from './lookAlikes';

/** An invented face whose print is the unit vector given. */
function face(uuid: string, personKey: string | null, personFaces: number, print: number[]) {
    const norm = Math.hypot(...print);
    return {
        uuid,
        asset: `photo-${uuid}`,
        taken: '2020-01-01 10:00:00',
        personKey,
        person: personKey ? `Name ${personKey}` : null,
        personFaces,
        centerX: 0.5,
        centerY: 0.5,
        size: 0.2,
        roll: null,
        yaw: null,
        camera: null,
        attributes: {},
        print: Float32Array.from(print, (x) => x / norm),
    } satisfies PrintedFace;
}

// Alex and Sam lean the same way; Robin stands apart; two strangers, one
// close to Alex.
const faces = [
    ...[0, 1, 2, 3, 4].map((i) => face(`A${i}`, 'P-ALEX', 5, [1, 0.05 * i, 0])),
    ...[0, 1, 2, 3, 4].map((i) => face(`S${i}`, 'P-SAM', 5, [0.7 + 0.05 * i, 0.7, 0])),
    ...[0, 1, 2, 3, 4].map((i) => face(`R${i}`, 'P-ROBIN', 5, [0, 0.05 * i, 1])),
    face('X1', null, 1, [0.98, 0.02, 0.1]),
    face('X2', 'P-ONCE', 1, [0, 1, 0]),
    // Too few faces to stand for someone.
    face('T1', 'P-TWO', 2, [1, 1, 1]),
    // Nobody named them, and they look just like Alex: Alex again, most likely.
    ...[0, 1, 2, 3, 4].map((i) => ({
        ...face(`U${i}`, 'P-UNNAMED', 5, [1, 0.04 * i, 0]),
        person: null,
    })),
];
const vectors = new Float32Array(faces.length * 3);
faces.forEach((f, i) => vectors.set(f.print, i * 3));
const index = indexLookAlikes(faces, vectors);

describe('look-alikes', () => {
    it('compares the people with enough faces, and keeps the faces met once apart', () => {
        expect(index.people.map((p) => p.personKey)).toEqual([
            'P-ALEX',
            'P-SAM',
            'P-ROBIN',
            'P-UNNAMED',
        ]);
        expect(index.strangers.map((row) => faces[row].uuid)).toEqual(['X1', 'X2']);
    });

    it('ranks who looks most like someone, with the two faces most alike', () => {
        const found = lookAlikesOf(index, 'P-ALEX', 2);
        expect(found.map((l) => l.person.personKey)).toEqual(['P-SAM', 'P-ROBIN']);
        expect(found[0].similarity).toBeGreaterThan(found[1].similarity);
        // Alex's face leaning most towards Sam, and Sam's leaning most towards Alex.
        expect(found[0].mine.uuid).toBe('A4');
        expect(found[0].theirs.uuid).toBe('S4');
        expect(lookAlikesOf(index, 'P-TWO')).toEqual([]);
        // Only named people are offered as look-alikes, to someone nobody named too.
        expect(lookAlikesOf(index, 'P-UNNAMED', 1)[0].person.personKey).toBe('P-ALEX');
    });

    it('finds the stranger most like someone', () => {
        expect(strangerTwin(index, 'P-ALEX')?.face.uuid).toBe('X1');
        expect(strangerTwin(index, 'P-NOBODY')).toBeNull();
    });

    it('finds the library’s most alike pair of people', () => {
        const [first] = libraryTwins(index, 1);
        expect([first.a.personKey, first.b.personKey].sort()).toEqual(['P-ALEX', 'P-SAM']);
        expect([first.faceA.uuid, first.faceB.uuid].sort()).toEqual(['A4', 'S4']);
    });
});
