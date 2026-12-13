import { describe, expect, it } from 'vitest';
import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
import { MAP_PEOPLE, mapColouring, type Palette } from './mapColours';

/** Colours as words, to read the tests by. */
const palette: Palette = {
    categorical: (slot) => `hue${slot}`,
    wide: (slot) => `wide${slot}`,
    ramp: (t) => `ramp${t.toFixed(2)}`,
    mix: (from, to, t) => `${from}>${to}@${t.toFixed(2)}`,
    neutral: 'grey',
    highlight: 'picked',
};

function face(uuid: string, extra: Partial<PrintedFace> = {}): PrintedFace {
    return {
        uuid,
        asset: `photo-${uuid}`,
        taken: '2020-05-01 10:00:00',
        personKey: null,
        person: null,
        personFaces: 1,
        centerX: 0.5,
        centerY: 0.5,
        size: 0.2,
        roll: null,
        yaw: null,
        camera: null,
        attributes: {},
        print: new Float32Array(128),
        ...extra,
    };
}

describe('colouring the map', () => {
    it('gives the people met most a hue each, and leaves everyone else grey', () => {
        const faces = [
            face('A1', { personKey: 'P-ALEX', person: 'Alex Example', personFaces: 3 }),
            face('A2', { personKey: 'P-ALEX', person: 'Alex Example', personFaces: 3 }),
            face('S1', { personKey: 'P-SAM', person: null, personFaces: 2 }),
            face('X1', { personKey: 'P-ONCE', personFaces: 1 }),
        ];
        const { colourOf, legend, guessed } = mapColouring('person', faces, palette);
        expect(colourOf(faces[0])).toBe('wide0');
        expect(colourOf(faces[2])).toBe('wide1');
        expect(colourOf(faces[3])).toBeNull();
        expect(legend).toEqual([
            { label: 'Alex', colour: 'wide0' },
            { label: 'Not named', colour: 'wide1' },
        ]);
        expect(guessed).toBe(false);
        // No more people in colour than the palette tells apart.
        const many = Array.from({ length: 20 }, (_, i) =>
            face(`F${i}`, { personKey: `P-${i}`, person: `Person ${i}`, personFaces: 5 })
        );
        expect(mapColouring('person', many, palette).legend).toHaveLength(MAP_PEOPLE);
    });

    it('colours Photos’ guesses by code, the ones that mean "none" grey', () => {
        const faces = [
            face('M', { attributes: { gender: 1, smile: 2, glasses: 3 } }),
            face('F', { attributes: { gender: 2, smile: 1, glasses: 2 } }),
            face('U'),
        ];
        const gender = mapColouring('gender', faces, palette);
        expect(faces.map(gender.colourOf)).toEqual(['hue0', 'hue1', null]);
        expect(gender.legend.map((l) => l.label)).toEqual(['Male', 'Female']);
        expect(gender.guessed).toBe(true);
        const smile = mapColouring('smile', faces, palette);
        expect(faces.map(smile.colourOf)).toEqual(['hue3', null, null]);
        expect(smile.legend).toEqual([
            { label: 'Smiling', colour: 'hue3' },
            { label: 'Not smiling', colour: 'grey' },
        ]);
        const glasses = mapColouring('glasses', faces, palette);
        expect(faces.map(glasses.colourOf)).toEqual([null, 'hue6', null]);
    });

    it('runs age along the ramp, youngest palest', () => {
        const faces = [
            face('a', { attributes: { age: 2 } }),
            face('b', { attributes: { age: 5 } }),
        ];
        const age = mapColouring('age', faces, palette);
        expect(faces.map(age.colourOf)).toEqual(['ramp0.00', 'ramp1.00']);
        // Ages 1 and 2 share their words: each says its code, so no two read the same.
        const young = [1, 2, 5].map((code) => face(`y${code}`, { attributes: { age: code } }));
        expect(mapColouring('age', young, palette).legend.map((l) => l.label)).toEqual([
            'Baby or toddler (1)',
            'Baby or toddler (2)',
            'Adult',
        ]);
    });

    it('colours a turned head by its side, a face straight on grey', () => {
        const turn = mapColouring('turn', [], palette);
        expect(turn.colourOf(face('l', { yaw: -0.8 }))).toBe('grey>hue0@1.00');
        expect(turn.colourOf(face('c', { yaw: 0 }))).toBe('grey>hue1@0.00');
        expect(turn.colourOf(face('r', { yaw: 0.4 }))).toBe('grey>hue1@0.50');
        expect(turn.colourOf(face('n'))).toBeNull();
    });

    it('runs the dates along the ramp, first to last, with a tick each year or so', () => {
        const faces = [
            face('a', { taken: '2014-01-01 00:00:00' }),
            face('m', { taken: '2019-01-01 00:00:00' }),
            face('b', { taken: '2024-01-01 00:00:00' }),
        ];
        const date = mapColouring('date', faces, palette);
        expect(faces.map(date.colourOf)).toEqual(['ramp0.00', 'ramp0.50', 'ramp1.00']);
        expect(date.legend).toEqual([]);
        expect(date.scale!.colours).toHaveLength(5);
        const ticks = date.scale!.ticks;
        expect(ticks[0]).toEqual({ label: '2015', at: expect.closeTo(0.1, 2) });
        expect(ticks.length).toBeLessThanOrEqual(6);
        expect(ticks.every((t) => t.at >= 0 && t.at <= 1)).toBe(true);
    });

    it('gives the cameras that took most faces a hue each, the rest grey', () => {
        const faces = [
            face('a', { camera: 'iPhone 99' }),
            face('b', { camera: 'iPhone 99' }),
            face('c', { camera: 'Pocket Cam' }),
            face('d'),
        ];
        const camera = mapColouring('camera', faces, palette);
        expect(faces.map(camera.colourOf)).toEqual(['hue0', 'hue0', 'hue1', null]);
        expect(camera.legend.map((l) => l.label)).toEqual([
            'iPhone 99',
            'Pocket Cam',
            'Other or unknown',
        ]);
    });

    it('gives the person picked a colour even when not among those met most', () => {
        const many = Array.from({ length: 30 }, (_, i) =>
            face(`F${i}`, { personKey: `P-${i % 15}`, person: `Person ${i % 15}`, personFaces: 9 })
        );
        const shy = face('S', { personKey: 'P-SHY', person: 'Shy One', personFaces: 2 });
        const person = mapColouring('person', [...many, shy], palette, 'P-SHY');
        expect(person.colourOf(shy)).toBe('picked');
        expect(person.legend.at(-1)).toEqual({ label: 'Shy', colour: 'picked' });
        // Other colourings leave the picked group alone: its colours mean what they say.
        const smile = mapColouring('smile', [shy], palette, 'P-SHY');
        expect(smile.colourOf(shy)).toBeNull();
    });
});
