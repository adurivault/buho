import { describe, expect, test } from 'vitest';
import type { LayerSpecification, LineLayerSpecification } from 'maplibre-gl';
import { FADE_IN, ROADS, TOWN_PATHS, arrival, buildBasemap, roadScale } from './basemap';

const SOURCE = { type: 'vector' as const, url: 'https://example.test/tiles.json' };
const COLORS = {
    ground: '#f3f2ef',
    road: '#aeaaa4',
    building: '#e7e5e0',
    water: '#a7cbe8',
    park: '#dfe5d6',
};
const style = buildBasemap(COLORS, SOURCE);
const layerOf = (id: string) => style.layers.find((layer) => layer.id === id) as LayerSpecification;

/** A zoom curve's stops as [zoom, output] pairs. */
function stops(curve: unknown): [number, unknown][] {
    const items = (curve as unknown[]).slice(3);
    const pairs: [number, unknown][] = [];
    for (let i = 0; i < items.length; i += 2) pairs.push([items[i] as number, items[i + 1]]);
    return pairs;
}

/** A road's own value at each stop: the plain branch of `['case', ramp|tunnel, other, own]`. */
const own = (value: unknown) => (value as unknown[])[3];

const roadPaint = (id: string) => (layerOf(id) as LineLayerSpecification).paint!;
const widths = (id: string) =>
    new Map(stops(roadPaint(id)['line-width']).map(([z, v]) => [z, own(v) as number]));
const colors = (id: string) =>
    stops(roadPaint(id)['line-color']).map(([z, v]): [number, unknown] => [z, own(v)]);

describe('buildBasemap', () => {
    test('draws from the given tiles, with no label', () => {
        expect(style.sources).toEqual({ openmaptiles: SOURCE });
        expect(style.layers.some((layer) => layer.type === 'symbol')).toBe(false);
        expect(layerOf('background')).toMatchObject({
            paint: { 'background-color': COLORS.ground },
        });
    });

    test('brings every road in from the ground: its colour at its entry, its tone later', () => {
        for (const road of ROADS) {
            const curve = colors(road.id);
            expect(curve[0]).toEqual([road.entry, COLORS.ground]);
            expect(layerOf(road.id)).toMatchObject({ minzoom: road.entry });
            const settled = curve.find(([z]) => z >= road.entry + FADE_IN)!;
            expect(settled[1]).not.toBe(COLORS.ground);
        }
    });

    test('ranks the roads by width at every zoom, the motorway widest', () => {
        const order = ROADS.map((road) => widths(road.id));
        for (const zoom of [13, 14, 15.5, 17, 20]) {
            const atZoom = order.map((curve) => curve.get(zoom)!);
            expect([...atZoom].sort((a, b) => a - b)).toEqual(atZoom);
        }
    });

    test('thickens every road smoothly, never by a step', () => {
        for (const road of ROADS) {
            const curve = [...widths(road.id)];
            for (let i = 1; i < curve.length; i++) {
                const ratio = curve[i][1] / curve[i - 1][1];
                expect(ratio).toBeGreaterThanOrEqual(1);
                expect(ratio).toBeLessThan(1.7);
            }
        }
    });

    test('brings the parks and the buildings in from the ground too, buildings with no outline', () => {
        for (const id of ['park', 'building']) {
            const paint = (layerOf(id) as { paint: Record<string, unknown> }).paint;
            expect(stops(paint['fill-color'])[0][1]).toBe(COLORS.ground);
            expect(paint).not.toHaveProperty('fill-outline-color');
        }
    });

    test("leaves a town's pavements and cycleways out of the trails", () => {
        expect(JSON.stringify(layerOf('road_trail'))).toContain(JSON.stringify(TOWN_PATHS));
    });
});

describe('arrival', () => {
    test('rises from 0 at the entry to 1 a fade later, eased at both ends', () => {
        expect(arrival(11.9, 12)).toBe(0);
        expect(arrival(12, 12)).toBe(0);
        expect(arrival(12 + FADE_IN / 2, 12)).toBeCloseTo(0.5);
        expect(arrival(12 + FADE_IN, 12)).toBe(1);
        expect(arrival(12.1, 12)).toBeLessThan(0.1 / FADE_IN);
    });
});

describe('roadScale', () => {
    test('grows with the zoom, and holds past its ends', () => {
        expect(roadScale(2)).toBe(roadScale(4));
        expect(roadScale(24)).toBe(roadScale(22));
        for (let zoom = 4; zoom < 22; zoom += 0.5) {
            expect(roadScale(zoom + 0.5)).toBeGreaterThan(roadScale(zoom));
        }
    });
});
