import { describe, expect, it } from 'vitest';
import {
    centre,
    centroids,
    closestGroups,
    closestPair,
    closestTo,
    dot,
    graph,
    layout,
    nearest,
    principal,
    random,
} from './resemblance';

/**
 * Invented prints: `clusters` groups of `size` unit vectors in `d`
 * dimensions, each group around an axis of its own, a little noise on all.
 * Group g's faces are rows g*size … (g+1)*size - 1.
 */
function invent(clusters: number, size: number, d = 16, noise = 0.25, seed = 3) {
    const next = random(seed);
    const n = clusters * size;
    const vectors = new Float32Array(n * d);
    for (let i = 0; i < n; i++) {
        const axis = Math.floor(i / size);
        let squares = 0;
        for (let k = 0; k < d; k++) {
            const value = (k === axis ? 1 : 0) + (next() - 0.5) * noise;
            vectors[i * d + k] = value;
            squares += value * value;
        }
        for (let k = 0; k < d; k++) vectors[i * d + k] /= Math.sqrt(squares);
    }
    return { vectors, n, d, groupOf: (i: number) => Math.floor(i / size) };
}

describe('preparing prints', () => {
    it('takes out what all prints share and keeps them unit length', () => {
        const { vectors, n, d } = invent(3, 10);
        const centred = centre(vectors, n, d);
        for (let i = 0; i < n; i++) expect(dot(centred, d, i, i)).toBeCloseTo(1, 5);
        // Two faces of one group still agree; two of different groups now disagree.
        expect(dot(centred, d, 0, 1)).toBeGreaterThan(0.5);
        expect(dot(centred, d, 0, 15)).toBeLessThan(0);
    });

    it('finds each face’s nearest prints, most alike first', () => {
        const { vectors, n, d, groupOf } = invent(3, 10);
        const found = nearest(vectors, n, d, 5);
        expect(found.k).toBe(5);
        for (let i = 0; i < n; i++) {
            const row = Array.from(found.index.slice(i * 5, i * 5 + 5));
            expect(row).not.toContain(i);
            expect(row.every((j) => groupOf(j) === groupOf(i))).toBe(true);
            const sims = Array.from(found.similarity.slice(i * 5, i * 5 + 5));
            expect([...sims].sort((a, b) => b - a)).toEqual(sims);
        }
        // Fewer faces than asked for: as many as there are.
        expect(nearest(vectors, 3, d, 5).k).toBe(2);
    });

    it('weighs each edge between 0 and 1, once per pair of faces', () => {
        const { vectors, n, d } = invent(2, 8);
        const edges = graph(nearest(vectors, n, d, 4), n);
        const keys = new Set(edges.map((e) => `${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}`));
        expect(keys.size).toBe(edges.length);
        for (const e of edges) {
            expect(e.weight).toBeGreaterThan(0);
            expect(e.weight).toBeLessThanOrEqual(1);
        }
    });
});

describe('laying faces out', () => {
    const { vectors, n, d, groupOf } = invent(4, 25);
    const centred = centre(vectors, n, d);
    const edges = graph(nearest(centred, n, d, 8), n);
    const start = principal(centred, n, d);

    it('starts from the prints’ two main directions, within ±10', () => {
        for (const value of start) {
            expect(Number.isFinite(value)).toBe(true);
            expect(Math.abs(value)).toBeLessThanOrEqual(10 + 1e-6);
        }
    });

    it('puts each face next to faces of its own group, the same way every time', () => {
        const positions = layout(edges, start, n, { epochs: 120 });
        let same = 0;
        for (let i = 0; i < n; i++) {
            let best = -1;
            let bestDistance = Infinity;
            for (let j = 0; j < n; j++) {
                if (j === i) continue;
                const distance = Math.hypot(
                    positions[i * 2] - positions[j * 2],
                    positions[i * 2 + 1] - positions[j * 2 + 1]
                );
                if (distance < bestDistance) {
                    bestDistance = distance;
                    best = j;
                }
            }
            if (groupOf(best) === groupOf(i)) same += 1;
        }
        expect(same / n).toBeGreaterThan(0.9);
        expect(layout(edges, start, n, { epochs: 120 })).toEqual(positions);
    });

    it('reports the layout as it forms', () => {
        const seen: number[] = [];
        layout(edges, start, n, { epochs: 30, every: 10, onEpoch: (_, epoch) => seen.push(epoch) });
        expect(seen).toEqual([10, 20, 30]);
    });
});

describe('look-alikes', () => {
    // Groups 0 and 1 lean towards each other; group 2 stands apart.
    const d = 3;
    const vectors = Float32Array.from(
        [
            [1, 0, 0],
            [0.9, 0.436, 0],
            [0.6, 0.8, 0],
            [0.436, 0.9, 0],
            [0, 0, 1],
        ].flat()
    );
    const group = Int32Array.from([0, 0, 1, 1, 2]);
    const centres = centroids(vectors, d, group, 3);

    it('finds the group most like another, most alike first', () => {
        const found = closestGroups(centres, d, 0, 2);
        expect(found.map((f) => f.group)).toEqual([1, 2]);
        expect(found[0].similarity).toBeGreaterThan(found[1].similarity);
        expect(closestGroups(centres, d, 0, 2, (g) => g !== 1).map((f) => f.group)).toEqual([2]);
    });

    it('finds the two faces, one from each group, most alike', () => {
        expect(closestPair(vectors, d, [0, 1], [2, 3])).toMatchObject({ a: 1, b: 2 });
        expect(closestPair(vectors, d, [], [2])).toBeNull();
    });

    it('finds the face nearest a group’s centroid among others', () => {
        expect(closestTo(vectors, d, centres.slice(0, 3), [2, 3, 4])).toMatchObject({ index: 2 });
    });
});
