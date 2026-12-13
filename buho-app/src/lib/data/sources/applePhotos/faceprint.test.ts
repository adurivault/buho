import { describe, expect, it } from 'vitest';
import { decodeFaceprint, FACEPRINT_DIMENSIONS } from './faceprint';
import { inventFaceprint, unitVector } from './library.testutil';

describe('decodeFaceprint', () => {
    it('reads the unit vector of a one-block print', () => {
        const vector = decodeFaceprint(inventFaceprint(unitVector(10, 0.28)));
        expect(vector).toHaveLength(FACEPRINT_DIMENSIONS);
        expect(vector![10]).toBeCloseTo(Math.sqrt(1 - 0.28 ** 2), 5);
        expect(vector![11]).toBeCloseTo(0.28, 5);
    });

    it('finds the vector in whichever block holds one', () => {
        const vector = decodeFaceprint(inventFaceprint(unitVector(2), { blocks: 2, at: 1 }));
        expect(vector![2]).toBeCloseTo(1, 5);
    });

    it('reads a block on its own, without the envelope', () => {
        const blob = inventFaceprint(unitVector(4)).slice(42);
        expect(blob).toHaveLength(560);
        expect(decodeFaceprint(blob)![4]).toBeCloseTo(1, 5);
    });

    it('gives nothing rather than noise for a layout it does not know', () => {
        // Not of length 1: not a print this reader knows how to place.
        expect(decodeFaceprint(inventFaceprint(unitVector(4).map((x) => x * 2)))).toBeNull();
        const wrongMagic = inventFaceprint(unitVector(4));
        wrongMagic[0] = 0;
        expect(decodeFaceprint(wrongMagic)).toBeNull();
        expect(decodeFaceprint(new Uint8Array(12))).toBeNull();
    });
});
