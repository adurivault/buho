import { describe, expect, test } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import { quietBasemap } from './quietBasemap';

/** A small style shaped like OpenFreeMap's: invented, not a copy of theirs. */
const STYLE: StyleSpecification = {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'https://example.test/tiles.json' } },
    layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#111111' } },
        {
            id: 'park',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'park',
            paint: { 'fill-color': '#223322' },
        },
        {
            id: 'landcover_wood',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'landcover',
            paint: { 'fill-color': '#202020', 'fill-opacity': 0.4 },
        },
        {
            id: 'landuse_residential',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'landuse',
            paint: { 'fill-color': '#0d0d0d' },
        },
        {
            id: 'water',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'water',
            paint: { 'fill-color': '#1b1b1d', 'fill-antialias': false },
        },
        {
            id: 'waterway',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'waterway',
            paint: { 'line-color': '#1b1b1d', 'line-width': 2 },
        },
        {
            id: 'building',
            type: 'fill',
            source: 'openmaptiles',
            'source-layer': 'building',
            minzoom: 12,
            paint: { 'fill-color': '#0a0a0a' },
        },
        {
            id: 'highway_path',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            filter: ['==', ['get', 'class'], 'path'],
            paint: { 'line-color': '#1b1b1d' },
        },
        {
            id: 'highway_minor',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            minzoom: 8,
            paint: { 'line-color': '#181818' },
        },
        {
            id: 'railway',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            paint: {
                'line-color': '#232323',
                'line-width': ['interpolate', ['exponential', 1.3], ['zoom'], 16, 3, 20, 7],
            },
        },
        {
            id: 'railway_dashline',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            paint: { 'line-color': '#0c0c0c', 'line-dasharray': [0.3, 3] },
        },
        {
            id: 'highway_major_subtle',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            minzoom: 6,
            maxzoom: 11,
            paint: {
                'line-color': '#2a2a2a',
                'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0, 8, 2],
                'line-opacity': ['step', ['zoom'], 0.4, 9, 1],
                'line-blur': ['interpolate', ['linear'], ['get', 'rank'], 1, 0, 5, 1],
            },
        },
        {
            id: 'highway_major_casing',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            paint: { 'line-color': 'rgba(60,60,60,0.8)', 'line-width': 3 },
        },
        {
            id: 'highway_major_inner',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            paint: { 'line-color': '#121212', 'line-width': 2 },
        },
        {
            id: 'boundary_state',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'boundary',
            filter: ['==', ['get', 'admin_level'], 4],
            paint: { 'line-color': '#363636' },
        },
        {
            id: 'boundary_country',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'boundary',
            filter: ['!=', ['get', 'maritime'], 1],
            paint: { 'line-color': '#3b3b3b' },
        },
        {
            id: 'boundary_any',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'boundary',
            paint: { 'line-color': '#3b3b3b' },
        },
        {
            id: 'highway_name_motorway',
            type: 'symbol',
            source: 'openmaptiles',
            'source-layer': 'transportation_name',
            layout: { 'text-field': '{ref}' },
        },
        {
            id: 'place_suburb',
            type: 'symbol',
            source: 'openmaptiles',
            'source-layer': 'place',
            layout: { 'text-field': '{name}' },
        },
    ],
};

describe('quietBasemap', () => {
    const quiet = quietBasemap(STYLE, { water: '#2a5f8f' });
    const ids = quiet.layers.map((layer) => layer.id);
    const layerOf = (id: string) => quiet.layers.find((layer) => layer.id === id);
    const filterOf = (id: string) => {
        const layer = layerOf(id);
        return layer && 'filter' in layer ? layer.filter : undefined;
    };

    test('drops every label: place names, road names and shields', () => {
        expect(ids).not.toContain('highway_name_motorway');
        expect(ids).not.toContain('place_suburb');
        expect(quiet.layers.some((layer) => layer.type === 'symbol')).toBe(false);
    });

    test('keeps the buildings and the smallest streets', () => {
        expect(ids).toContain('building');
        expect(ids).toContain('highway_minor');
    });

    test('gives the towns, parks and woods no colour of their own', () => {
        expect(ids).not.toContain('landuse_residential');
        expect(ids).not.toContain('park');
        expect(ids).not.toContain('landcover_wood');
    });

    test("keeps only countries' borders, on top of each layer's own filter", () => {
        const country = ['==', ['get', 'admin_level'], 2];
        expect(filterOf('boundary_state')).toEqual([
            'all',
            ['==', ['get', 'admin_level'], 4],
            country,
        ]);
        expect(filterOf('boundary_country')).toEqual([
            'all',
            ['!=', ['get', 'maritime'], 1],
            country,
        ]);
        expect(filterOf('boundary_any')).toEqual(country);
    });

    test('draws roads without their edges, each in the colour its edge had', () => {
        expect(ids).not.toContain('highway_major_casing');
        expect(layerOf('highway_major_inner')?.paint).toEqual({
            'line-color': 'rgba(60,60,60,0.8)',
            'line-width': 2,
        });
        // A road with no edge keeps its own colour.
        expect(layerOf('highway_minor')?.paint).toEqual({ 'line-color': '#181818' });
    });

    test("drops a town's footways, cycleways and service roads, and keeps the trails", () => {
        const noTownClutter = [
            'all',
            ['!=', ['get', 'class'], 'service'],
            [
                '!',
                [
                    'all',
                    ['match', ['get', 'class'], ['rail', 'transit'], true, false],
                    ['==', ['get', 'brunnel'], 'tunnel'],
                ],
            ],
            [
                '!',
                [
                    'all',
                    ['==', ['get', 'class'], 'path'],
                    [
                        'match',
                        ['get', 'subclass'],
                        ['footway', 'pedestrian', 'steps', 'corridor', 'platform', 'cycleway'],
                        true,
                        false,
                    ],
                ],
            ],
        ];
        expect(filterOf('highway_path')).toEqual([
            'all',
            ['==', ['get', 'class'], 'path'],
            noTownClutter,
        ]);
        expect(filterOf('highway_minor')).toEqual(noTownClutter);
    });

    test('draws railways as a thin plain line, without their ties', () => {
        expect(ids).not.toContain('railway_dashline');
        expect(layerOf('railway')?.paint).toEqual({ 'line-color': '#232323', 'line-width': 1 });
    });

    test('keeps the rivers and canals, not the streams', () => {
        expect(filterOf('waterway')).toEqual([
            'match',
            ['get', 'class'],
            ['river', 'canal'],
            true,
            false,
        ]);
    });

    test('paints the water and the rivers one blue, keeping the rest of their paint', () => {
        const water = quiet.layers.find((layer) => layer.id === 'water');
        const waterway = quiet.layers.find((layer) => layer.id === 'waterway');
        expect(water?.paint).toEqual({
            'fill-color': '#2a5f8f',
            'fill-outline-color': '#2a5f8f',
            'fill-antialias': false,
        });
        expect(waterway?.paint).toEqual({ 'line-color': '#2a5f8f', 'line-width': 2 });
    });

    test('brings each level half a zoom step later, its zoom curves with it', () => {
        const subtle = layerOf('highway_major_subtle');
        expect(subtle?.minzoom).toBe(6.5);
        expect(subtle?.maxzoom).toBe(11.5);
        expect(subtle?.paint).toEqual({
            'line-color': '#2a2a2a',
            'line-width': ['interpolate', ['linear'], ['zoom'], 6.5, 0, 8.5, 2],
            'line-opacity': ['step', ['zoom'], 0.4, 9.5, 1],
            // Follows the data, not the zoom: left as it was.
            'line-blur': ['interpolate', ['linear'], ['get', 'rank'], 1, 0, 5, 1],
        });
        // A layer with no threshold of its own keeps none.
        expect(layerOf('water')).not.toHaveProperty('minzoom');
    });

    test('holds back what the tiles bring in: streets and trails at 12.5, buildings at 14.5', () => {
        expect(layerOf('highway_minor')?.minzoom).toBe(12.5);
        expect(layerOf('highway_path')?.minzoom).toBe(12.5);
        expect(layerOf('building')?.minzoom).toBe(14.5);
    });

    test('leaves the style it was given alone', () => {
        expect(STYLE.layers).toHaveLength(19);
        expect(STYLE.layers.find((layer) => layer.id === 'highway_minor')?.minzoom).toBe(8);
        expect(STYLE.layers.find((layer) => layer.id === 'highway_major_inner')?.paint).toEqual({
            'line-color': '#121212',
            'line-width': 2,
        });
        expect(STYLE.layers.find((layer) => layer.id === 'boundary_any')).not.toHaveProperty(
            'filter'
        );
        expect(STYLE.layers.find((layer) => layer.id === 'water')?.paint).toEqual({
            'fill-color': '#1b1b1d',
            'fill-antialias': false,
        });
    });
});
