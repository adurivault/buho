import { describe, expect, it } from 'vitest';
import { fitFlat, fitSpace, project, toFlat, toSpace } from './projection';

const still = { yaw: 0, pitch: 0 };

describe('projecting the arrangement', () => {
    it('frames a flat map on all but its strays, one scale for both axes', () => {
        // A 10 × 4 rectangle of points, and one stray far out.
        const flat: number[] = [];
        for (let i = 0; i <= 100; i++) flat.push((i % 11) - 5, Math.floor(i / 11) * 0.5 - 2);
        flat.push(500, 500);
        const n = flat.length / 2;
        const fit = fitFlat(toSpace(Float32Array.from(flat), n), n, 220, 120, 10);
        expect(fit.eye).toBe(0);
        expect(fit.scale).toBeCloseTo(20, 0);
        const corner = project(5, 2, 0, still, fit);
        expect(corner.x).toBeCloseTo(210, 0);
        expect(corner.grow).toBe(1);
    });

    it('frames a space so it fits whichever way it is turned, nearer points larger', () => {
        const points = Float32Array.from([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]);
        const fit = fitSpace(points, 6, 200, 200, 0);
        const centre = project(0, 0, 0, still, fit);
        expect(centre.x).toBeCloseTo(100);
        expect(centre.y).toBeCloseTo(100);
        // Turned a quarter: what was in front is now to the side, and the side in front.
        const front = project(0, 0, 1, { yaw: Math.PI / 2, pitch: 0 }, fit);
        expect(front.depth).toBeCloseTo(0);
        expect(front.x).toBeGreaterThan(100);
        const side = project(-1, 0, 0, { yaw: Math.PI / 2, pitch: 0 }, fit);
        expect(side.depth).toBeCloseTo(1);
        expect(side.grow).toBeGreaterThan(1);
        // Whichever way it is turned, every point stays in the box.
        for (const yaw of [0, 0.7, 2, 4]) {
            for (const pitch of [-1, 0, 1]) {
                for (let i = 0; i < 6; i++) {
                    const p = project(
                        points[i * 3],
                        points[i * 3 + 1],
                        points[i * 3 + 2],
                        { yaw, pitch },
                        fit
                    );
                    expect(p.x).toBeGreaterThanOrEqual(-1e-6);
                    expect(p.x).toBeLessThanOrEqual(200 + 1e-6);
                }
            }
        }
    });

    it('lays a flat map in space on z = 0, and leaves a space as it is', () => {
        expect(Array.from(toSpace(Float32Array.from([1, 2, 3, 4]), 2))).toEqual([1, 2, 0, 3, 4, 0]);
        const space = Float32Array.from([1, 2, 3]);
        expect(toSpace(space, 1)).toBe(space);
        expect(Array.from(toFlat(Float32Array.from([1, 2, 3, 4, 5, 6]), 2))).toEqual([1, 2, 4, 5]);
    });
});
