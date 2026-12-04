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
            paint: { 'fill-color': '#0a0a0a' },
        },
        {
            id: 'highway_minor',
            type: 'line',
            source: 'openmaptiles',
            'source-layer': 'transportation',
            paint: { 'line-color': '#181818' },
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

    test('drops every label: place names, road names and shields', () => {
        expect(ids).not.toContain('highway_name_motorway');
        expect(ids).not.toContain('place_suburb');
        expect(quiet.layers.some((layer) => layer.type === 'symbol')).toBe(false);
    });

    test('keeps the buildings and the smallest streets', () => {
        expect(ids).toContain('building');
        expect(ids).toContain('highway_minor');
        expect(ids).toContain('landuse_residential');
    });

    test('gives the parks and woods no colour of their own', () => {
        expect(ids).not.toContain('park');
        expect(ids).not.toContain('landcover_wood');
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

    test('leaves the style it was given alone', () => {
        expect(STYLE.layers).toHaveLength(10);
        expect(STYLE.layers.find((layer) => layer.id === 'water')?.paint).toEqual({
            'fill-color': '#1b1b1d',
            'fill-antialias': false,
        });
    });
});
