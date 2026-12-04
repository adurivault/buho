/**
 * The basemap every map in the app draws on: OpenFreeMap's style quietened so
 * the data reads first — every label gone (place names, street names, road
 * shields, water names), no green for the parks and woods, and the water in
 * one blue (`--map-water`). Buildings and streets stay, down to the smallest,
 * so a city keeps its grain.
 *
 * A map takes `BASEMAP_URL[theme]` as its style and `quietTransform` as its
 * `transformStyle`, on creation and on every `setStyle`. Only the style
 * changes; the tiles are the same.
 */
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Theme } from '#lib/stores/themeStore.svelte.ts';
import { themeHex } from './themeColors';

/** The classic (full) OpenFreeMap style per theme, before it is quietened. */
export const BASEMAP_URL: Record<Theme, string> = {
    dark: 'https://tiles.openfreemap.org/styles/dark',
    light: 'https://tiles.openfreemap.org/styles/positron',
};

export interface QuietBasemapColors {
    /** The sea, the rivers and the canals, as `#rrggbb`. */
    water: string;
}

const sourceLayer = (layer: LayerSpecification): string | undefined =>
    'source-layer' in layer ? layer['source-layer'] : undefined;

/** Parks, woods and grass: drawn as the ground around them. */
function isGreen(layer: LayerSpecification): boolean {
    if (layer.type !== 'fill') return false;
    const from = sourceLayer(layer);
    if (from === 'park') return true;
    return (from === 'landcover' || from === 'landuse') && /park|wood|grass/.test(layer.id);
}

function paintWater(layer: LayerSpecification, water: string): LayerSpecification {
    const from = sourceLayer(layer);
    if (layer.type === 'fill' && from === 'water') {
        return {
            ...layer,
            paint: { ...layer.paint, 'fill-color': water, 'fill-outline-color': water },
        };
    }
    if (layer.type === 'line' && from === 'waterway') {
        return { ...layer, paint: { ...layer.paint, 'line-color': water } };
    }
    return layer;
}

/** Pure: the fetched style, quietened. */
export function quietBasemap(
    style: StyleSpecification,
    colors: QuietBasemapColors
): StyleSpecification {
    return {
        ...style,
        layers: style.layers
            // Every label is a symbol layer, and every symbol layer is a label
            // (or a shield, or a one-way arrow).
            .filter((layer) => layer.type !== 'symbol' && !isGreen(layer))
            .map((layer) => paintWater(layer, colors.water)),
    };
}

/**
 * For MapLibre's `transformStyle`: the water is read off the theme when the
 * style arrives, so a theme switch's `setStyle` paints it in the new one.
 */
export function quietTransform(
    _previous: StyleSpecification | undefined,
    next: StyleSpecification
): StyleSpecification {
    return quietBasemap(next, { water: themeHex('--map-water', '#2a5f8f') });
}
