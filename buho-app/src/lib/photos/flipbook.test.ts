import { describe, expect, it } from 'vitest';
import type { FlipFace, PersonTraits } from '#lib/data/queries/photosQueries.ts';
import { ROLL_SIGN, alignFace, blendWindow, indexAt } from './flipbook';
import {
    availableMeasures,
    measureById,
    orderFaces,
    rowEnds,
    swarm,
    traitRow,
    TRAITS,
} from './faceMeasures';
import { cutRegion } from './faceCuts';

/** An invented face, in an invented photo. */
function flip(uuid: string, taken: string, extra: Partial<FlipFace> = {}): FlipFace {
    return {
        uuid,
        asset: `photo-${uuid}`,
        taken,
        personKey: 'P-ALEX',
        centerX: 0.5,
        centerY: 0.5,
        size: 0.2,
        roll: null,
        yaw: null,
        quality: null,
        blur: null,
        attributes: {},
        ...extra,
    };
}

function person(key: string, traits: PersonTraits['traits']): PersonTraits {
    return { personKey: key, name: null, faces: 20, face: null, traits };
}

describe('ordering faces', () => {
    const faces = [
        flip('A', '2019-01-01 10:00:00', { yaw: 0.4 }),
        flip('B', '2019-02-01 10:00:00', { yaw: -0.9 }),
        flip('C', '2019-03-01 10:00:00'),
        flip('D', '2019-04-01 10:00:00', { yaw: 0.4 }),
        flip('E', '2019-05-01 10:00:00', { yaw: 0 }),
    ];

    it('runs from the lowest value to the highest, the unmeasured last', () => {
        const turned = orderFaces(faces, measureById('turn'));
        // Equal turns keep the order they were taken in.
        expect(turned.map((f) => f.uuid)).toEqual(['B', 'E', 'A', 'D', 'C']);
        expect(orderFaces(faces, measureById('date')).map((f) => f.uuid)).toEqual([
            'A',
            'B',
            'C',
            'D',
            'E',
        ]);
    });

    it('offers only the measures enough faces carry', () => {
        const usable = availableMeasures(faces);
        expect(usable).toContain('turn');
        expect(usable).toContain('date');
        expect(usable).not.toContain('tilt');
        expect(usable).not.toContain('quality');
    });

    it('says a turn and a tilt in degrees, with their side', () => {
        const turn = measureById('turn');
        const left = turn.format(-Math.PI / 6);
        const right = turn.format(Math.PI / 6);
        expect(left).toMatch(/^30° (left|right)$/);
        expect(right).toMatch(/^30° (left|right)$/);
        expect(left).not.toBe(right);
        expect(turn.format(0)).toBe('0°');
        expect(measureById('size').format(0.25)).toBe(
            `${(25).toLocaleString()}% of the picture across`
        );
    });
});

describe('the flipbook', () => {
    it('finds the face under the pointer, within the strip', () => {
        expect(indexAt(0, 100, 4)).toBe(0);
        expect(indexAt(26, 100, 4)).toBe(1);
        expect(indexAt(99.9, 100, 4)).toBe(3);
        expect(indexAt(-5, 100, 4)).toBe(0);
        expect(indexAt(150, 100, 4)).toBe(3);
        expect(indexAt(10, 100, 0)).toBe(0);
    });

    it('blends the faces around the one shown, as many as the ends allow', () => {
        expect(blendWindow(5, 20, 5)).toEqual([3, 4, 5, 6, 7]);
        expect(blendWindow(0, 20, 5)).toEqual([0, 1, 2, 3, 4]);
        expect(blendWindow(19, 20, 5)).toEqual([15, 16, 17, 18, 19]);
        expect(blendWindow(1, 3, 15)).toEqual([0, 1, 2]);
        expect(blendWindow(0, 0, 5)).toEqual([]);
    });

    it('centres a face, sizes it to the same share, and turns it back by its tilt', () => {
        const a = alignFace({ centerX: 0.25, centerY: 0.75, size: 0.1, roll: 0.4 }, 1000, 500, 300);
        // Photos' origin is at the bottom left: only the vertical axis flips.
        expect(a.x).toBe(250);
        expect(a.y).toBe(125);
        // A face 100 px across, drawn 42% of 300 px.
        expect(a.scale).toBeCloseTo(1.26);
        expect(a.angle).toBeCloseTo(-ROLL_SIGN * 0.4);
        expect(
            alignFace({ centerX: 0.5, centerY: 0.5, size: 0.1, roll: null }, 10, 10, 10).angle
        ).toBe(0);
    });

    it('cuts a square around a face, wide enough to turn, kept small', () => {
        const region = cutRegion({ centerX: 0.5, centerY: 0.5, size: 0.1 }, 1000, 800, 56);
        expect(region.span).toBeCloseTo(320);
        expect(region.x).toBeCloseTo(500 - 160);
        expect(region.y).toBeCloseTo(400 - 160);
        expect(region.side).toBe(56);
        expect(cutRegion({ centerX: 0.5, centerY: 0.5, size: 0.01 }, 1000, 800, 560).side).toBe(32);
    });
});

describe('people, trait by trait', () => {
    it('places only those with enough faces carrying the trait', () => {
        const people = [
            person('P-ALEX', { smile: { value: 0.6, faces: 40 } }),
            person('P-SAM', { smile: { value: 0.2, faces: 3 } }),
            person('P-ROBIN', { camera: { value: 0.1, faces: 12 } }),
        ];
        expect(traitRow(people, 'smile').map((r) => [r.person.personKey, r.value])).toEqual([
            ['P-ALEX', 0.6],
        ]);
        expect(traitRow(people, 'smile', 1)).toHaveLength(2);
        expect(traitRow(people, 'eyes')).toEqual([]);
    });

    it('says each trait in words, guessed or measured', () => {
        const smile = TRAITS.find((t) => t.id === 'smile')!;
        expect(smile.source).toBe('guessed');
        expect(smile.describe(0.5, 12)).toContain('as Photos guessed');
        const camera = TRAITS.find((t) => t.id === 'camera')!;
        // A small turn is what facing the camera means: drawn on the right.
        expect(camera.reversed).toBe(true);
        expect(camera.describe(Math.PI / 18, 30)).toContain('10°');
    });

    it('names who sits furthest out at each end of a row', () => {
        const camera = TRAITS.find((t) => t.id === 'camera')!;
        const named = (key: string, name: string | null) => ({ ...person(key, {}), name });
        // Facing the camera is a small turn, drawn on the right.
        const [left, right] = rowEnds(camera, [
            { person: named('P-ALEX', 'Alex Example'), value: Math.PI / 4, x: 10 },
            { person: named('P-SAM', null), value: Math.PI / 36, x: 300 },
        ]);
        expect(left).toBe(`Turns away · Alex ${(45).toLocaleString()}°`);
        expect(right).toBe(`Not named ${(5).toLocaleString()}° · Faces it`);
        expect(rowEnds(camera, [])).toEqual(['Turns away', 'Faces it']);
    });

    it('swarms the faces so none sits on another, each as near its own spot as it can', () => {
        const xs = [50, 52, 54, 200];
        const ys = swarm(xs, 10, 60);
        // Alone, a face stays on the middle line.
        expect(ys[0]).toBe(30);
        expect(ys[3]).toBe(30);
        // Three abreast fill the band without touching.
        for (let i = 0; i < 3; i++) {
            expect(ys[i]).toBeGreaterThanOrEqual(10 - 1e-9);
            expect(ys[i]).toBeLessThanOrEqual(50 + 1e-9);
            for (let j = i + 1; j < 3; j++) {
                expect(Math.hypot(xs[i] - xs[j], ys[i] - ys[j])).toBeGreaterThanOrEqual(20 - 1e-6);
            }
        }
        // A fourth at the same spot finds no room: it stays in the band all the same.
        const crowded = swarm([50, 50, 50, 50], 10, 60);
        for (const y of crowded) {
            expect(y).toBeGreaterThanOrEqual(10 - 1e-9);
            expect(y).toBeLessThanOrEqual(50 + 1e-9);
        }
        expect(swarm([], 10, 60)).toEqual([]);
    });
});
