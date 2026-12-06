/**
 * The basemap every map in the app draws on: OpenFreeMap's style quietened so
 * the data reads first — every label gone (place names, street names, road
 * shields, water names), no tint for towns, parks or woods, no border but
 * countries', roads drawn without their edges, railways as thin lines, nothing
 * underground, no footways, cycleways, service roads or streams, and the
 * water in one blue (`--map-water`). Buildings and streets stay, down to the
 * smallest, and so do the trails, so a city keeps its grain and the country
 * its paths. Each level of detail comes half a zoom step later than OpenFreeMap
 * has it, so the map stays light without leaving the reader lost.
 *
 * A map takes `BASEMAP_URL[theme]` as its style and `quietTransform` as its
 * `transformStyle`, on creation and on every `setStyle`. Only the style
 * changes; the tiles are the same.
 */
import type {
    ExpressionSpecification,
    FilterSpecification,
    LayerSpecification,
    LineLayerSpecification,
    StyleSpecification,
} from 'maplibre-gl';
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

/**
 * Towns, parks, woods and grass: drawn as the ground around them. Seen from
 * afar, the towns' grey makes blotches; up close the buildings and streets
 * show where the town is.
 */
function isLandTint(layer: LayerSpecification): boolean {
    if (layer.type !== 'fill') return false;
    const from = sourceLayer(layer);
    if (from === 'park' || from === 'landuse') return true;
    return from === 'landcover' && /park|wood|grass/.test(layer.id);
}

/** A country's border, the only administrative line kept: regions, departments and towns go. */
const COUNTRY: ExpressionSpecification = ['==', ['get', 'admin_level'], 2];

/** Rivers and canals: the streams, ditches and drains that thread every region go. */
const RIVERS: ExpressionSpecification = [
    'match',
    ['get', 'class'],
    ['river', 'canal'],
    true,
    false,
];

/**
 * Everything but a town's clutter: pavements, crossings, pedestrian streets,
 * steps, cycleways (drawn apart along every boulevard, and the tiles cannot
 * tell them from a greenway), and service roads (alleys, car parks,
 * driveways). Trails (`path`) and bridleways stay — out of town they are often
 * the only lines there are, and a track played on a walk belongs on one.
 */
const NO_TOWN_CLUTTER: ExpressionSpecification = [
    'all',
    ['!=', ['get', 'class'], 'service'],
    // Railways underground (the metro, the RER under Paris): nothing of them shows.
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

/**
 * The layer, drawing only what `condition` also lets through, whatever the
 * layer is called. A layer left with nothing to draw (the dark style's
 * `boundary_state`, regions only) simply draws nothing.
 */
function narrow(layer: LineLayerSpecification, condition: ExpressionSpecification) {
    // OpenFreeMap writes its filters as expressions, which `all` can join; a
    // legacy filter could not be joined to an expression.
    const filter: FilterSpecification = layer.filter
        ? ['all', layer.filter as ExpressionSpecification, condition]
        : condition;
    return { ...layer, filter };
}

/** What each kind of line keeps. */
function narrowLines(layer: LayerSpecification): LayerSpecification {
    if (layer.type !== 'line') return layer;
    switch (sourceLayer(layer)) {
        case 'boundary':
            return narrow(layer, COUNTRY);
        case 'waterway':
            return narrow(layer, RIVERS);
        case 'transportation':
            return narrow(layer, NO_TOWN_CLUTTER);
        default:
            return layer;
    }
}

/** A railway's ties: the dashes drawn over its line, which go. */
const isRailTies = (layer: LayerSpecification) =>
    layer.type === 'line' &&
    sourceLayer(layer) === 'transportation' &&
    layer.id.includes('dashline');

/** A railway as a thin plain line, quieter than the roads. */
function plainRail(layer: LayerSpecification): LayerSpecification {
    if (layer.type !== 'line' || !layer.id.includes('railway')) return layer;
    return { ...layer, paint: { ...layer.paint, 'line-width': 1 } };
}

const isRoadEdge = (layer: LayerSpecification): layer is LineLayerSpecification =>
    layer.type === 'line' && sourceLayer(layer) === 'transportation' && layer.id.includes('casing');

type LineColor = NonNullable<LineLayerSpecification['paint']>['line-color'];

/**
 * Roads without their edges: each `…casing` layer goes, and the road it edged
 * (its `…inner` twin) takes its colour. Not the road's own: the dark style
 * draws its main roads as a grey edge round a centre darker than the ground,
 * which on its own would vanish. Each kind of road keeps a colour of its own.
 */
function withoutRoadEdges(layers: LayerSpecification[]): LayerSpecification[] {
    const edgeColor = new Map<string, LineColor>();
    for (const layer of layers) {
        const color = isRoadEdge(layer) ? layer.paint?.['line-color'] : undefined;
        if (color !== undefined) edgeColor.set(layer.id.replace('casing', 'inner'), color);
    }
    return layers
        .filter((layer): boolean => !isRoadEdge(layer))
        .map((layer) => {
            const color = edgeColor.get(layer.id);
            if (color === undefined || layer.type !== 'line') return layer;
            return { ...layer, paint: { ...layer.paint, 'line-color': color } };
        });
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

/** How much later each level of detail comes, in zoom steps. */
export const ZOOM_DELAY = 0.5;

/**
 * What the tiles bring in rather than the style: the small streets and trails
 * come with the z12 tiles and the buildings with the z14 ones, whatever the
 * layer's own threshold says. Held back as much as the rest, by their layers.
 */
const TILE_LEVELS: Record<string, number> = { highway_minor: 12, highway_path: 12, building: 14 };

const ZOOM_CURVES = new Set(['interpolate', 'interpolate-hcl', 'interpolate-lab', 'step']);

/**
 * A value that follows the zoom (a width, a colour), its stops moved later.
 * Both curves keep their stops in (zoom, output) pairs from the fourth item on:
 * `[interpolate, how, input, z, out, …]`, `[step, input, out, z, out, …]`.
 */
function laterCurve(value: unknown): unknown {
    if (!Array.isArray(value) || !ZOOM_CURVES.has(value[0])) return value;
    const input = value[0] === 'step' ? value[1] : value[2];
    if (!Array.isArray(input) || input[0] !== 'zoom') return value;
    return value.map((item, i) => (i >= 3 && (i - 3) % 2 === 0 ? Number(item) + ZOOM_DELAY : item));
}

const laterProps = (props: object) =>
    Object.fromEntries(Object.entries(props).map(([name, value]) => [name, laterCurve(value)]));

/** The layer, coming and going `ZOOM_DELAY` later, its zoom curves with it. */
function later(layer: LayerSpecification): LayerSpecification {
    const out: Record<string, unknown> = { ...layer };
    if (layer.minzoom !== undefined) out.minzoom = layer.minzoom + ZOOM_DELAY;
    if (layer.maxzoom !== undefined) out.maxzoom = Math.min(24, layer.maxzoom + ZOOM_DELAY);
    const tiles = TILE_LEVELS[layer.id];
    if (tiles !== undefined) {
        out.minzoom = Math.max(Number(out.minzoom ?? 0), tiles + ZOOM_DELAY);
    }
    if (layer.paint) out.paint = laterProps(layer.paint);
    if (layer.layout) out.layout = laterProps(layer.layout);
    return out as LayerSpecification;
}

/** Pure: the fetched style, quietened. */
export function quietBasemap(
    style: StyleSpecification,
    colors: QuietBasemapColors
): StyleSpecification {
    // Every label is a symbol layer, and every symbol layer is a label (or a
    // shield, or a one-way arrow).
    const drawn = style.layers.filter(
        (layer) => layer.type !== 'symbol' && !isLandTint(layer) && !isRailTies(layer)
    );
    return {
        ...style,
        layers: withoutRoadEdges(drawn).map((layer) =>
            later(plainRail(narrowLines(paintWater(layer, colors.water))))
        ),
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
