import { describe, expect, it } from 'vitest';
import { lifeDays } from './life';
import { generatePhotos } from './photos';

const until = new Date(2026, 5, 1);
const { photos, faces, scenes } = generatePhotos({ until });

describe('the sample library', () => {
    it('is the size of one somebody keeps on a phone', () => {
        expect(photos.length).toBeGreaterThan(3000);
        expect(photos.length).toBeLessThan(9000);
        expect(faces.length).toBeGreaterThan(1000);
        expect(faces.length).toBeLessThan(8000);
    });

    it('has a scene to draw for every picture, with its faces', () => {
        const drawn = new Map<string, number>();
        for (const { asset } of faces) drawn.set(asset, (drawn.get(asset) ?? 0) + 1);
        for (const photo of photos) {
            expect(scenes.get(photo.uuid)?.faces).toHaveLength(photo.faces);
            expect(drawn.get(photo.uuid) ?? 0).toBe(photo.faces);
        }
    });

    it('is fullest on the trips', () => {
        const away = new Set(lifeDays({ until }).flatMap(({ date, trip }) => (trip ? [date] : [])));
        const onTrips = photos.filter(({ date }) => away.has(date)).length;
        expect(onTrips / away.size).toBeGreaterThan(
            4 * ((photos.length - onTrips) / (1461 - away.size))
        );
    });

    it('keeps its scores where Photos keeps them', () => {
        for (const { scores } of photos) {
            for (const id of [
                'overall',
                'curation',
                'promotion',
                'highlight_visibility',
            ] as const) {
                const score = scores[id];
                if (score == null) continue;
                expect(score).toBeGreaterThanOrEqual(0);
                expect(score).toBeLessThanOrEqual(1);
            }
            expect(scores.failure ?? 0).toBeLessThanOrEqual(0);
            expect(Math.abs(scores.pleasant_lighting ?? 0)).toBeLessThanOrEqual(1);
        }
    });

    it('gives each person one key face, and faces that look alike', () => {
        const byPerson = Map.groupBy(faces, ({ personKey }) => personKey!);
        for (const own of byPerson.values()) {
            expect(own.filter(({ keyFace }) => keyFace)).toHaveLength(1);
        }
        const [one, other] = [...byPerson.values()].sort((a, b) => b.length - a.length);
        const like = (a: Float32Array, b: Float32Array) =>
            a.reduce((sum, x, i) => sum + x * b[i], 0);
        expect(like(one[0].print!, one[1].print!)).toBeGreaterThan(
            like(one[0].print!, other[0].print!) + 0.2
        );
    });

    it('is the same every time', () => {
        expect(generatePhotos({ until }).photos[100]).toEqual(photos[100]);
    });
});
