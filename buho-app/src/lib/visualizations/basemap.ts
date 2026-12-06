/**
 * The basemap every map in the app draws on, made to carry data: a warm, flat
 * ground, the water in one blue, the parks and woods a green shade apart,
 * buildings as plain blocks with no outline, and the roads a few tones off
 * the ground, so the marks drawn over them keep the eye. No label, no road
 * edge, no texture. Its layers are its own, drawn from OpenFreeMap's tiles.
 *
 * It holds together across scales by three rules:
 *
 * - **Every kind of line comes in from nothing.** The tiles bring each road
 *   class at a zoom of their own (`entry`): motorways at z4, every street of a
 *   city at once at z12 (more length than all the other roads together), the
 *   trails at z13. A class arrives as a hairline in the ground's own colour and
 *   takes `FADE_IN` zoom steps to reach its weight and its tone, so no zoom
 *   step has a whole network appear. Parks and buildings fade in the same way.
 * - **The ranks keep their distance.** A class's width is a fixed share of one
 *   width that follows the zoom (`roadScale`), and its tone a fixed share of
 *   the way from the ground to `--map-road`: a motorway against a street at
 *   z12 is still that at z17.
 * - **Widths grow smoothly and slower than the ground.** A line thickens as the
 *   reader comes closer, so blocks keep their proportions, but less than the
 *   map spreads, so a zoom out never turns a city into a blot.
 *
 * Tones are mixes of ground and road colour rather than opacities: two
 * translucent strokes darken where they cross, and every junction would show
 * as a dot.
 *
 * A map takes `basemapStyle()` as its style, and again on a theme switch: the
 * colours are read off the theme when it is called.
 */
import { interpolateLab, rgb } from 'd3';
import type {
    ExpressionSpecification,
    LayerSpecification,
    SourceSpecification,
    StyleSpecification,
} from 'maplibre-gl';
import { themeHex } from './themeColors';

export interface BasemapColors {
    /** The land, as `#rrggbb`. */
    ground: string;
    /** The strongest road; every other line takes its tone between the ground and it. */
    road: string;
    /** Buildings, close to the ground. */
    building: string;
    /** The sea, the lakes, the rivers and the canals. */
    water: string;
    /** Parks, gardens and woods. */
    park: string;
}

/** OpenFreeMap's vector tiles (the OpenMapTiles schema). */
export const BASEMAP_SOURCE: SourceSpecification = {
    type: 'vector',
    url: 'https://tiles.openfreemap.org/planet',
};

/** How many zoom steps a class takes from its arrival to its full weight and tone. */
export const FADE_IN = 2.5;

/** The share of its width a class arrives with: a hairline, never nothing. */
const ARRIVAL_WIDTH = 0.35;

/** A road on a slip road (a motorway's ramp) against its class. */
const RAMP_WIDTH = 0.6;

/** A road in a tunnel, against its class's tone. */
const TUNNEL_TONE = 0.4;

const MAX_ZOOM = 22;
/** The zoom curves are written as a stop every half step, eased between. */
const STEP = 0.5;

/**
 * How far a class has arrived, from 0 at its entry to 1 `FADE_IN` steps
 * later, eased at both ends so it neither starts nor stops with a jolt.
 */
export function arrival(zoom: number, entry: number): number {
    const t = Math.min(1, Math.max(0, (zoom - entry) / FADE_IN));
    return t * t * (3 - 2 * t);
}

/**
 * The motorway's width in pixels at a few zooms, geometric in between: slow
 * while a view holds a whole region (more roads come into it than leave),
 * faster up close, where the streets start to fill the gaps between blocks.
 */
const ROAD_SCALE: [zoom: number, width: number][] = [
    [4, 1],
    [8, 1.5],
    [12, 3],
    [14, 5],
    [16, 10],
    [18, 26],
    [22, 180],
];

/** The widest road's width at `zoom`, every other class a share of it. */
export function roadScale(zoom: number): number {
    const last = ROAD_SCALE.length - 1;
    if (zoom <= ROAD_SCALE[0][0]) return ROAD_SCALE[0][1];
    if (zoom >= ROAD_SCALE[last][0]) return ROAD_SCALE[last][1];
    const i = ROAD_SCALE.findIndex(([z]) => z > zoom);
    const [z0, w0] = ROAD_SCALE[i - 1];
    const [z1, w1] = ROAD_SCALE[i];
    return w0 * (w1 / w0) ** ((zoom - z0) / (z1 - z0));
}

/** A value that follows the zoom from `entry` on, as a stop every half step. */
function zoomCurve(entry: number, value: (zoom: number) => unknown): ExpressionSpecification {
    const stops: unknown[] = [];
    for (let zoom = entry; zoom <= MAX_ZOOM; zoom += STEP) stops.push(zoom, value(zoom));
    return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const toHex = (color: string) => rgb(color).formatHex();

/** A kind of line, drawn from the quietest (first, underneath) to the boldest. */
interface LineKind {
    id: string;
    /** Which features of `transportation` (or `waterway`) it draws. */
    filter: ExpressionSpecification;
    /** The zoom the tiles bring it at. */
    entry: number;
    /** Its width, as a share of `roadScale`. */
    weight: number;
    /** Its tone, from 0 (the ground) to 1 (`--map-road`). */
    tone: number;
}

const CLASS = ['get', 'class'] satisfies ExpressionSpecification;
const isClass = (...classes: string[]): ExpressionSpecification =>
    classes.length === 1 ? ['==', CLASS, classes[0]] : ['match', CLASS, classes, true, false];

const IS_RAMP: ExpressionSpecification = ['==', ['get', 'ramp'], 1];
const IS_TUNNEL: ExpressionSpecification = ['==', ['get', 'brunnel'], 'tunnel'];

/**
 * The paths of a town rather than of the country: pavements, crossings,
 * pedestrian streets, steps, station platforms and cycleways (drawn apart
 * along every boulevard). In a city they outweigh every street put together.
 */
export const TOWN_PATHS = ['footway', 'pedestrian', 'steps', 'corridor', 'platform', 'cycleway'];

/**
 * The roads, quietest first. Trails and farm tracks, which out of town are
 * often the only lines there are, but not a town's pavements and cycleways;
 * no service roads (car parks, driveways).
 */
export const ROADS: LineKind[] = [
    {
        id: 'road_trail',
        filter: [
            'all',
            isClass('path', 'track'),
            ['!', ['match', ['get', 'subclass'], TOWN_PATHS, true, false]],
        ],
        entry: 13,
        weight: 0.14,
        tone: 0.45,
    },
    { id: 'road_street', filter: isClass('minor'), entry: 12, weight: 0.3, tone: 0.6 },
    { id: 'road_tertiary', filter: isClass('tertiary'), entry: 11, weight: 0.42, tone: 0.7 },
    { id: 'road_secondary', filter: isClass('secondary'), entry: 9, weight: 0.55, tone: 0.78 },
    { id: 'road_primary', filter: isClass('primary'), entry: 7, weight: 0.7, tone: 0.86 },
    { id: 'road_trunk', filter: isClass('trunk'), entry: 5, weight: 0.85, tone: 0.94 },
    { id: 'road_motorway', filter: isClass('motorway'), entry: 4, weight: 1, tone: 1 },
];

/** Railways above ground and off the sidings: thin, as quiet as the streets. */
const RAIL: LineKind = {
    id: 'railway',
    filter: ['all', isClass('rail'), ['!', ['has', 'service']], ['!', IS_TUNNEL]],
    entry: 8,
    weight: 0.16,
    tone: 0.6,
};

/** Rivers and canals, the streams and ditches that thread every region left out. */
const WATERWAYS: LineKind[] = [
    { id: 'waterway_canal', filter: isClass('canal'), entry: 12, weight: 0.3, tone: 1 },
    { id: 'waterway_river', filter: isClass('river'), entry: 3, weight: 0.4, tone: 1 },
];

/** Parks and woods; not meadows or fields, which tile the whole countryside. */
const PARKS: ExpressionSpecification = [
    'any',
    ['==', CLASS, 'wood'],
    [
        'match',
        ['get', 'subclass'],
        ['park', 'garden', 'golf_course', 'recreation_ground', 'village_green'],
        true,
        false,
    ],
];
const PARK_ENTRY = 10;

/** Buildings come with the z14 tiles. */
const BUILDING_ENTRY = 14;

/** A country's border, the only one drawn: regions, departments and towns go. */
const COUNTRY_BORDER: ExpressionSpecification = [
    'all',
    ['==', ['get', 'admin_level'], 2],
    ['!=', ['get', 'maritime'], 1],
];
const BORDER_TONE = 0.8;

const SOURCE = 'openmaptiles';

function strokeWidth(kind: LineKind, zoom: number): number {
    const grown = ARRIVAL_WIDTH + (1 - ARRIVAL_WIDTH) * arrival(zoom, kind.entry);
    return round(kind.weight * roadScale(zoom) * grown);
}

function lineLayer(
    kind: LineKind,
    sourceLayer: string,
    width: (zoom: number) => unknown,
    color: (zoom: number) => unknown
): LayerSpecification {
    return {
        id: kind.id,
        type: 'line',
        source: SOURCE,
        'source-layer': sourceLayer,
        minzoom: kind.entry,
        filter: kind.filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
            'line-width': zoomCurve(kind.entry, width),
            'line-color': zoomCurve(kind.entry, color),
        },
    } as LayerSpecification;
}

/** A fill that fades in from the ground's colour to `color` from `entry` on. */
function fillLayer(
    id: string,
    sourceLayer: string,
    entry: number,
    fade: (t: number) => string,
    filter?: ExpressionSpecification
): LayerSpecification {
    return {
        id,
        type: 'fill',
        source: SOURCE,
        'source-layer': sourceLayer,
        minzoom: entry,
        ...(filter && { filter }),
        paint: { 'fill-color': zoomCurve(entry, (zoom) => toHex(fade(arrival(zoom, entry)))) },
    } as LayerSpecification;
}

/** Pure: the basemap in the given colours, over the given vector source. */
export function buildBasemap(
    colors: BasemapColors,
    source: SourceSpecification = BASEMAP_SOURCE
): StyleSpecification {
    const toRoad = interpolateLab(colors.ground, colors.road);
    const toWater = interpolateLab(colors.ground, colors.water);
    const toPark = interpolateLab(colors.ground, colors.park);
    const toBuilding = interpolateLab(colors.ground, colors.building);
    const toned = (tone: number) => toHex(toRoad(tone));

    const road = (kind: LineKind) =>
        lineLayer(
            kind,
            'transportation',
            (zoom) => {
                const width = strokeWidth(kind, zoom);
                return ['case', IS_RAMP, round(width * RAMP_WIDTH), width];
            },
            (zoom) => {
                const tone = kind.tone * arrival(zoom, kind.entry);
                return ['case', IS_TUNNEL, toned(tone * TUNNEL_TONE), toned(tone)];
            }
        );
    const waterway = (kind: LineKind) =>
        lineLayer(
            kind,
            'waterway',
            (zoom) => strokeWidth(kind, zoom),
            (zoom) => toHex(toWater(arrival(zoom, kind.entry)))
        );

    const layers: LayerSpecification[] = [
        { id: 'background', type: 'background', paint: { 'background-color': colors.ground } },
        fillLayer('park', 'landcover', PARK_ENTRY, toPark, PARKS),
        {
            id: 'water',
            type: 'fill',
            source: SOURCE,
            'source-layer': 'water',
            filter: ['all', ['!=', CLASS, 'swimming_pool'], ['!', IS_TUNNEL]],
            paint: { 'fill-color': colors.water },
        },
        ...WATERWAYS.map(waterway),
        fillLayer('building', 'building', BUILDING_ENTRY, toBuilding),
        lineLayer(
            RAIL,
            'transportation',
            (zoom) => strokeWidth(RAIL, zoom),
            (zoom) => toned(RAIL.tone * arrival(zoom, RAIL.entry))
        ),
        ...ROADS.map(road),
        {
            id: 'boundary_country',
            type: 'line',
            source: SOURCE,
            'source-layer': 'boundary',
            filter: COUNTRY_BORDER,
            layout: { 'line-join': 'round' },
            paint: { 'line-color': toned(BORDER_TONE), 'line-width': 0.8 },
        },
    ];

    return { version: 8, sources: { [SOURCE]: source }, layers };
}

/** The basemap in the current theme's colours (`--map-*` in app.css). */
export function basemapStyle(): StyleSpecification {
    return buildBasemap({
        ground: themeHex('--map-ground', '#f3f2ef'),
        road: themeHex('--map-road', '#aeaaa4'),
        building: themeHex('--map-building', '#e7e5e0'),
        water: themeHex('--map-water', '#a7cbe8'),
        park: themeHex('--map-park', '#dfe5d6'),
    });
}
