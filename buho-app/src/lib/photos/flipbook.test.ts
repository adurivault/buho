import { describe, expect, it } from 'vitest';
import type { FlipFace, FrameFace } from '#lib/data/queries/photosQueries.ts';
import {
    ROLL_SIGN,
    alignFace,
    codeSlot,
    companions,
    faceCounts,
    guessTracks,
    indexAt,
    tokenAt,
    wallLayout,
    yearTicks,
} from './flipbook';
import { cutRegion } from './faceCuts';

/** An invented face, in an invented photo. */
function flip(uuid: string, asset: string, taken: string, extra: Partial<FlipFace> = {}): FlipFace {
    return {
        uuid,
        asset,
        taken,
        personKey: 'P-ALEX',
        centerX: 0.5,
        centerY: 0.5,
        size: 0.2,
        roll: null,
        yaw: null,
        attributes: {},
        ...extra,
    };
}

function other(uuid: string, asset: string, extra: Partial<FrameFace> = {}): FrameFace {
    return {
        uuid,
        asset,
        personKey: null,
        person: null,
        personFaces: 1,
        centerX: 0.5,
        centerY: 0.5,
        size: 0.1,
        ...extra,
    };
}

describe('the guess tracks', () => {
    it('lays out each guess face by face, leaving out the ones never made', () => {
        const faces = [
            flip('F1', 'A', '2019-01-01 10:00:00', { attributes: { age: 3, smile: 2 } }),
            flip('F2', 'B', '2019-02-01 10:00:00', { attributes: { age: 4 } }),
            flip('F3', 'C', '2019-03-01 10:00:00', { attributes: { age: 3, face_mask: 0 } }),
        ];
        const tracks = guessTracks(faces);
        expect(tracks.map((t) => t.attribute)).toEqual(['age', 'smile']);
        expect(tracks[0]).toEqual({ attribute: 'age', codes: [3, 4], values: [3, 4, 3] });
        expect(tracks[1].values).toEqual([2, null, null]);
    });

    it('keeps a flag once it fired, and paints its "no" in the neutral', () => {
        const faces = [
            flip('F1', 'A', '2020-01-01 10:00:00', { attributes: { face_mask: 0 } }),
            flip('F2', 'B', '2020-02-01 10:00:00', { attributes: { face_mask: 1 } }),
        ];
        expect(guessTracks(faces).map((t) => t.attribute)).toEqual(['face_mask']);
        expect(codeSlot('face_mask', 0)).toBeNull();
        expect(codeSlot('face_mask', 1)).not.toBeNull();
    });

    it('gives a code the same colour for everyone', () => {
        expect(codeSlot('age', 1)).toBe(0);
        expect(codeSlot('age', 5)).toBe(4);
        expect(codeSlot('glasses', 3)).toBe(2);
    });
});

describe('the people in the same photo', () => {
    const faces = [
        flip('F1', 'A', '2019-01-01 10:00:00'),
        flip('F2', 'B', '2019-02-01 10:00:00'),
        flip('F3', 'C', '2019-03-01 10:00:00'),
    ];
    const frames = new Map<string, FrameFace[]>([
        [
            'A',
            [
                other('F1', 'A', { personKey: 'P-ALEX', personFaces: 3 }),
                other('S1', 'A', { personKey: 'P-SAM', person: 'Sam', personFaces: 2 }),
                other('X1', 'A', { personKey: 'P-PASSERBY' }),
                other('N1', 'A'),
            ],
        ],
        [
            'B',
            [
                other('F2', 'B', { personKey: 'P-ALEX', personFaces: 3 }),
                other('R1', 'B', { personKey: 'P-ROBIN', personFaces: 9 }),
            ],
        ],
        [
            'C',
            [
                other('F3', 'C', { personKey: 'P-ALEX', personFaces: 3 }),
                other('S2', 'C', { personKey: 'P-SAM', person: 'Sam', personFaces: 2 }),
                // Photos found the same person twice in one picture: once beside.
                other('S3', 'C', { personKey: 'P-SAM', person: 'Sam', personFaces: 2 }),
            ],
        ],
    ]);

    it('ranks them by how many faces they stand beside, passers-by left out', () => {
        const found = companions(faces, frames);
        expect(found.map((c) => [c.personKey, c.name, c.together, c.present])).toEqual([
            ['P-SAM', 'Sam', 2, [true, false, true]],
            ['P-ROBIN', null, 1, [false, true, false]],
        ]);
        expect(found[0].face.uuid).toBe('S1');
        expect(companions(faces, frames, 1)).toHaveLength(1);
    });

    it('counts the faces in each photo, the face itself included', () => {
        expect(faceCounts(faces, frames)).toEqual([4, 2, 3]);
        expect(faceCounts([flip('F9', 'Z', '2020-01-01 00:00:00')], frames)).toEqual([1]);
    });
});

describe('the axis and the pointer', () => {
    it('marks the first face of each year', () => {
        const faces = ['2018-12-31', '2019-01-01', '2019-06-01', '2021-01-01'].map((day, i) =>
            flip(`F${i}`, 'A', `${day} 12:00:00`)
        );
        expect(yearTicks(faces)).toEqual([
            { index: 0, year: 2018 },
            { index: 1, year: 2019 },
            { index: 3, year: 2021 },
        ]);
    });

    it('finds the face under the pointer, within the track', () => {
        expect(indexAt(0, 100, 4)).toBe(0);
        expect(indexAt(26, 100, 4)).toBe(1);
        expect(indexAt(99.9, 100, 4)).toBe(3);
        expect(indexAt(-5, 100, 4)).toBe(0);
        expect(indexAt(150, 100, 4)).toBe(3);
        expect(indexAt(10, 100, 0)).toBe(0);
    });
});

describe('levelling a face', () => {
    it('centres it, sizes it to the same share, and turns it back by its tilt', () => {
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

    it('cuts a square around it, wide enough to turn, kept small', () => {
        const region = cutRegion({ centerX: 0.5, centerY: 0.5, size: 0.1 }, 1000, 800, 56);
        expect(region.span).toBeCloseTo(320);
        expect(region.x).toBeCloseTo(500 - 160);
        expect(region.y).toBeCloseTo(400 - 160);
        expect(region.side).toBe(56);
        expect(cutRegion({ centerX: 0.5, centerY: 0.5, size: 0.01 }, 1000, 800, 560).side).toBe(32);
    });
});

describe('the wall', () => {
    const at = (taken: string[]) => taken.map((t, i) => flip(`F${i}`, 'A', `${t} 12:00:00`));

    it('stacks the faces in a column per period, empty ones kept, from the bottom', () => {
        const faces = at(['2019-02-01', '2019-03-01', '2021-07-01']);
        const layout = wallLayout(faces, 300, 100);
        expect(layout.bucket).toBe('year');
        expect(layout.bars.map((b) => [b.label, b.count])).toEqual([
            ['2019', 2],
            ['2020', 0],
            ['2021', 1],
        ]);
        const [first, second, third] = layout.tokens;
        // Two faces in 2019, side by side on the bottom row.
        expect(first.y).toBe(100 - layout.size);
        expect(second.y).toBe(first.y);
        expect(second.x).toBe(first.x + layout.size);
        expect(third.x).toBeGreaterThanOrEqual(200);
        expect(layout.size).toBeGreaterThan(0);
        expect(layout.size).toBeLessThanOrEqual(40);
    });

    it('fits the fullest column in the height, and picks the period that lets faces be largest', () => {
        const busy = at(
            Array.from({ length: 60 }, (_, i) => `2020-${String((i % 12) + 1).padStart(2, '0')}-01`)
        );
        const layout = wallLayout(busy, 240, 120);
        for (const token of layout.tokens) {
            expect(token.y).toBeGreaterThanOrEqual(0);
            expect(token.x + layout.size).toBeLessThanOrEqual(240 + 1e-9);
        }
        // Spread over one year's months, a column per month beats one per year.
        expect(layout.bucket).toBe('month');
        expect(layout.bars.filter((b) => b.label)).toEqual([
            { label: '2020', x: 0, width: 20, count: 5 },
        ]);
    });

    it('lays nothing out without faces or room, and finds the token under a point', () => {
        expect(wallLayout([], 100, 100).tokens).toEqual([]);
        expect(wallLayout(at(['2020-01-01']), 0, 100).tokens).toEqual([]);
        const layout = wallLayout(at(['2020-01-01']), 100, 50);
        const token = layout.tokens[0];
        expect(tokenAt(layout, token.x + 1, token.y + 1)).toEqual(token);
        expect(tokenAt(layout, token.x - 1, token.y - 1)).toBeNull();
    });
});
