import { describe, expect, it } from 'vitest';
import { DAY_MS, dayMs, daysBetween } from '#lib/utils/dates.ts';
import {
    boundsOf,
    buildPath,
    cityMoves,
    ease,
    legsBy,
    placeWords,
    reachBy,
    separate,
    spiralAt,
    spiralDay,
    spiralGeometry,
} from './timelapseBoard';

const FIRST = dayMs('2024-01-01');
const DAY = FIRST / DAY_MS;

describe('ease', () => {
    it('closes in on its target, and is there at once without a length', () => {
        expect(ease(0, 10, 0, 200)).toBe(0);
        expect(ease(0, 10, 200, 200)).toBeCloseTo(6.32, 2);
        expect(ease(0, 10, Infinity, 200)).toBe(10);
    });

    it('goes as far in two steps as in one', () => {
        expect(ease(ease(0, 10, 50, 200), 10, 50, 200)).toBeCloseTo(ease(0, 10, 100, 200), 10);
    });
});

describe('buildPath', () => {
    const path = buildPath(
        {
            // Home, still home, across town, then a week without a position.
            time: [DAY, DAY + 0.2, DAY + 0.5, DAY + 8, DAY + 8.25],
            lon: [2, 2.0001, 2.5, 5, 6],
            lat: [48, 48, 48.5, 45, 45],
        },
        FIRST
    );

    it('draws a leg between two places, not where the reader stood still or was lost', () => {
        expect(path.count).toBe(2);
        expect([...path.from]).toEqual([2, 48, 5, 45]);
        expect([...path.to]).toEqual([2.5, 48.5, 6, 45]);
        expect([...path.ends]).toEqual([0.5, 8.25]);
    });

    it('counts the legs over by a time', () => {
        expect(legsBy(path.ends, 0.4)).toBe(0);
        expect(legsBy(path.ends, 0.5)).toBe(1);
        expect(legsBy(path.ends, 100)).toBe(2);
    });

    it('widens the view with everywhere been so far', () => {
        const start = [
            [2, 48],
            [2.5, 48.5],
        ];
        expect(reachBy(path, 0)).toEqual(start);
        expect(reachBy(path, 1)).toEqual(start);
        expect(reachBy(path, 2)).toEqual([
            [2, 45],
            [6, 48.5],
        ]);
        expect(reachBy(buildPath({ time: [], lon: [], lat: [] }, FIRST), 0)).toBeNull();
    });

    it('boxes a stretch of places, the outermost left out if asked', () => {
        const places = new Float32Array(Array.from({ length: 101 }, (_, i) => [i, 100 - i]).flat());
        expect(boundsOf(places, 0, 101, 0)).toEqual([
            [0, 0],
            [100, 100],
        ]);
        expect(boundsOf(places, 0, 101, 0.1)).toEqual([
            [10, 10],
            [90, 90],
        ]);
        expect(boundsOf(places, 5, 5, 0)).toBeNull();
    });
});

describe('cityMoves', () => {
    const cities = {
        day: [0, 1, 2, 3, 4, 9, 10],
        name: [0, 0, 1, 0, 2, 1, 1],
        value: [1, 1, 1, 1, 1, 1, 1],
        labels: ['Annecy', 'Lyon', 'Nantes'],
    };

    it('draws a move between two mornings in a row, and none across a gap', () => {
        const { labels, moves, pairs } = cityMoves(cities, 8);
        expect(labels).toEqual(['Annecy', 'Lyon', 'Nantes']);
        expect(moves.day).toEqual([2, 3, 4]);
        expect(Array.from(moves.name, (pair) => pairs[pair])).toEqual([
            [0, 1],
            [1, 0],
            [0, 2],
        ]);
    });

    it('puts the towns with the fewest nights together, after the others', () => {
        const { labels, nights } = cityMoves(cities, 2);
        expect(labels).toEqual(['Annecy', 'Lyon']);
        expect(nights.name).toEqual([0, 0, 1, 0, 2, 1, 1]);
    });
});

describe('the spiral', () => {
    const first = '2022-10-01';
    const count = daysBetween(first, '2025-06-30');
    const g = spiralGeometry(first, count, 300, 200, [28, 15]);

    it('puts every 1st of January at the top, a year further out', () => {
        const [a, b] = ['2023-01-01', '2024-01-01'].map((day) =>
            spiralAt(g, first, daysBetween(first, day) - 1)
        );
        expect(a.angle).toBeCloseTo(-Math.PI / 2, 5);
        expect(b.angle).toBeCloseTo(-Math.PI / 2, 5);
        expect(b.radius - a.radius).toBeCloseTo(g.pitch, 5);
    });

    it('stays in its box, the last day’s bar included', () => {
        const { radius } = spiralAt(g, first, count - 1);
        expect(radius + g.pitch).toBeCloseTo(100 - 15, 5);
    });

    it('finds the day under a point of its bar', () => {
        for (const index of [0, 91, 92, 400, 823, count - 1]) {
            const { angle, radius } = spiralAt(g, first, index + 0.5);
            const r = radius + g.pitch / 2;
            const at = [g.cx + r * Math.cos(angle), g.cy + r * Math.sin(angle)] as const;
            expect(spiralDay(g, first, count, ...at)).toBe(index);
        }
        expect(spiralDay(g, first, count, 0, 0)).toBeNull();
        expect(spiralDay(g, first, count, g.cx, g.cy)).toBeNull();
    });
});

describe('placeWords', () => {
    it('keeps the words in the box and apart, the first in the middle', () => {
        const words = Array.from({ length: 12 }, (_, i) => ({ width: 60 - i * 3, height: 16 }));
        const places = placeWords(words, 260, 140);
        expect(places[0]).toEqual({ x: 130, y: 70 });
        places.forEach((a, i) => {
            expect(a).not.toBeNull();
            expect(a!.x - words[i].width / 2).toBeGreaterThanOrEqual(0);
            expect(a!.y + words[i].height / 2).toBeLessThanOrEqual(140);
            places.slice(i + 1).forEach((b, k) => {
                const other = words[i + 1 + k];
                const apart =
                    Math.abs(a!.x - b!.x) * 2 >= words[i].width + other.width ||
                    Math.abs(a!.y - b!.y) * 2 >= words[i].height + other.height;
                expect(apart).toBe(true);
            });
        });
    });

    it('leaves out what does not fit', () => {
        expect(placeWords([{ width: 300, height: 10 }], 200, 100)).toEqual([null]);
    });
});

describe('separate', () => {
    it('pushes two bubbles apart, the smaller one the further', () => {
        const big = { x: 0, y: 0, r: 20 };
        const small = { x: 10, y: 0, r: 5 };
        separate([big, small], 20);
        expect(Math.hypot(small.x - big.x, small.y - big.y)).toBeGreaterThanOrEqual(25);
        expect(Math.abs(small.x - 10)).toBeGreaterThan(Math.abs(big.x));
    });
});
