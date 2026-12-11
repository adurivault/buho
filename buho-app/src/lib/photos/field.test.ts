import { describe, expect, it } from 'vitest';
import { gridFor, layoutField, ranks } from './field';

describe('ranks', () => {
    it('turns values into ranks, ties side by side in their order', () => {
        expect(Array.from(ranks([0.3, 0.1, 0.3, 0.9]))).toEqual([0.375, 0.125, 0.625, 0.875]);
    });
});

describe('gridFor', () => {
    it('leaves room to spare, shaped like the box', () => {
        const { cols, rows } = gridFor(100, 2);
        expect(cols * rows).toBeGreaterThanOrEqual(120);
        expect(cols).toBeGreaterThan(rows);
    });
});

describe('layoutField', () => {
    it('gives every photo its own tile', () => {
        let seed = 3;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        // Many exact ties on both scores.
        const xs = Array.from({ length: 500 }, () => Math.round(rnd() * 5) / 5);
        const ys = Array.from({ length: 500 }, () => Math.round(rnd() * 5) / 5);
        const { photoAt, tileOf } = layoutField(xs, ys, 1.5);
        const tiles = Array.from(tileOf);
        expect(tiles.every((t) => t >= 0)).toBe(true);
        expect(new Set(tiles).size).toBe(500);
        tiles.forEach((tile, photo) => expect(photoAt[tile]).toBe(photo));
    });

    it('keeps the extremes in their corners', () => {
        const xs = [0, 1, 0.5, 0.5, 0.4, 0.6];
        const ys = [0, 1, 0.5, 0.4, 0.6, 0.5];
        const { cols, rows, tileOf } = layoutField(xs, ys, 1);
        const at = (photo: number) => ({
            x: tileOf[photo] % cols,
            y: Math.floor(tileOf[photo] / cols),
        });
        // Lowest on both: bottom left. Highest on both: top right.
        expect(at(0)).toEqual({ x: 0, y: rows - 1 });
        expect(at(1)).toEqual({ x: cols - 1, y: 0 });
    });
});
