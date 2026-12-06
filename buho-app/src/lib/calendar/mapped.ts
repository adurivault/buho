/**
 * Spotify Mapped: every track played, every message sent or received and every
 * Google activity, as a mark where you were when it happened.
 *
 * None of them carries coordinates. Each one is placed as the replay places its
 * marks (`trackLocator`): on its own day's track, at its minute. One on a day
 * with no track has nowhere to go and is left out.
 *
 * Hours of music played in one place would land on one spot and draw as one
 * mark. So that every one keeps its own, the marks that share a spot spread out
 * round it in a sunflower — the first on the spot, each next one a little
 * further out — as tight as they can be and still each be seen: at the map's
 * deepest zoom, neighbours overlap a touch (`layoutMarks`). Further out the
 * pile shrinks with the map. The modules on the map pile up together, oldest
 * first, so a message never hides under the track playing as it was sent.
 *
 * Each module has its own bar, grouped its own way: plays by artist, messages
 * by conversation, Google activity by service. Which groups wear a colour is
 * the view's to say: the ones with the most marks in it (`tallyInView`), each
 * keeping its colour while it stays among them (`assignSlots`).
 *
 * Pure (no DB, no DOM): `MappedMap.svelte` draws it.
 */
import type { ModuleId } from '#lib/data/modules.ts';
import type { MapBounds } from '#lib/visualizations/locationMapData.ts';
import { samplePos, type DayTrack } from '#lib/visualizations/dayRaceData.ts';
import { degreesPerPixel, trackLocator, type TrackSpot } from './replay';

/** The modules Spotify Mapped draws, in the order their bars stack. */
export const MAPPED_LAYERS = [
    'listening',
    'messages',
    'activity',
] as const satisfies readonly ModuleId[];
export type MappedLayer = (typeof MAPPED_LAYERS)[number];

/**
 * What every module's rows carry, oldest first. `kind` is the mark drawn when
 * more than one module is on the map, as the replay's `REPLAY_KIND`.
 */
export interface MappedRows {
    numRows: number;
    /** Wall-clock instant, epoch ms (stored timestamps are naive-as-UTC). */
    ms: ArrayLike<number | bigint>;
    /** What the module's bar groups by: an artist, a conversation, a service. */
    group: ArrayLike<string | null>;
    kind: ArrayLike<number>;
}

/** The plays, grouped by artist. */
export interface MappedPlayRows extends MappedRows {
    track: ArrayLike<string | null>;
}

/** The messages, grouped by conversation. */
export interface MappedMessageRows extends MappedRows {
    sender: ArrayLike<string | null>;
    network: ArrayLike<string | null>;
    /** The start of the text, enough for a tooltip. */
    text: ArrayLike<string | null>;
    mediaKind: ArrayLike<string | null>;
}

/** The Google activity, grouped by service. */
export interface MappedActivityRows extends MappedRows {
    action: ArrayLike<string | null>;
    label: ArrayLike<string | null>;
    secondary: ArrayLike<string | null>;
}

/** Each loaded module's rows: the tooltips read their details there. */
export interface MappedSources {
    listening?: MappedPlayRows;
    messages?: MappedMessageRows;
    activity?: MappedActivityRows;
}

/** Marks closer than this, in degrees (about 11 m), count as one spot. */
const SPOT_DEGREES = 1e-4;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** One module's rows placed on the days' tracks, before the piles spread. */
export interface PlacedLayer {
    /** Rows placed, in the order they happened. */
    count: number;
    ms: Float64Array;
    /** Where its day was at that minute. */
    lon: Float64Array;
    lat: Float64Array;
    /** Its group, as a place in `groups`. */
    group: Uint32Array;
    kind: Uint8Array;
    /** Its row in the module's rows, for the tooltip's details. */
    row: Uint32Array;
    /** Every group with a mark on the map, in the order they first appear. */
    groups: string[];
}

export type PlacedLayers = Partial<Record<MappedLayer, PlacedLayer>>;

/** Place every row with a group on its day's track. */
export function placeLayer(tracks: DayTrack[], rows: MappedRows): PlacedLayer {
    const locate = trackLocator(tracks);
    const spot: TrackSpot = { track: 0, minute: 0 };
    const at: [number, number] = [0, 0];

    const n = rows.numRows;
    const ms = new Float64Array(n);
    const lon = new Float64Array(n);
    const lat = new Float64Array(n);
    const row = new Uint32Array(n);
    const group = new Uint32Array(n);
    const kind = new Uint8Array(n);
    const ids = new Map<string, number>();
    const groups: string[] = [];

    let count = 0;
    for (let i = 0; i < n; i++) {
        const name = rows.group[i];
        if (!name) continue;
        const t = Number(rows.ms[i]);
        if (!locate(t, spot)) continue;
        samplePos(tracks[spot.track], spot.minute, at);

        let id = ids.get(name);
        if (id === undefined) {
            id = groups.length;
            ids.set(name, id);
            groups.push(name);
        }
        ms[count] = t;
        lon[count] = at[0];
        lat[count] = at[1];
        row[count] = i;
        group[count] = id;
        kind[count] = Number(rows.kind[i]);
        count++;
    }

    return {
        count,
        ms: ms.subarray(0, count),
        lon: lon.subarray(0, count),
        lat: lat.subarray(0, count),
        group: group.subarray(0, count),
        kind: kind.subarray(0, count),
        row: row.subarray(0, count),
        groups,
    };
}

/** Place every loaded module's rows. */
export function placeAll(tracks: DayTrack[], sources: MappedSources): PlacedLayers {
    const placed: PlacedLayers = {};
    for (const layer of MAPPED_LAYERS) {
        const rows = sources[layer];
        if (rows) placed[layer] = placeLayer(tracks, rows);
    }
    return placed;
}

/** The deepest the map zooms: the piles are laid out to be read there. */
export const MAPPED_MAX_ZOOM = 19;
/**
 * How far apart a pile's neighbours sit, in spacings (see `layoutMarks`): the
 * sunflower packs each mark about this far from the nearest, the first few
 * round the spot a little closer.
 */
export const PILE_NEIGHBOUR = 1.7;

/** The marks of the modules on the map, together, as they are drawn. */
export interface MappedDataset {
    /** Marks, oldest first across the modules. */
    count: number;
    /** The spot of the mark's pile: where the pile's first mark fell. */
    spotLon: Float64Array;
    spotLat: Float64Array;
    /**
     * Where the mark sits in its pile, east and north, in spacings: the k-th
     * mark of a pile √k out, k golden angles round (the first on the spot),
     * which packs a pile evenly into a disc whatever its size.
     */
    ringEast: Float32Array;
    ringNorth: Float32Array;
    /** Its module, as a place in `MAPPED_LAYERS`. */
    layer: Uint8Array;
    /** Its group, as a place in its module's `groups`. */
    group: Uint32Array;
    kind: Uint8Array;
    /** Its row in its module's rows. */
    row: Uint32Array;
}

/**
 * Lay the modules shown out together: merged oldest first, then piled up, so
 * every mark keeps a place of its own whichever modules are on. Where each is
 * drawn is `layoutMarks`'s to say.
 */
export function combineMapped(placed: PlacedLayers, shown: readonly MappedLayer[]): MappedDataset {
    const parts = MAPPED_LAYERS.flatMap((name, index) => {
        const layer = shown.includes(name) ? placed[name] : undefined;
        return layer && layer.count > 0 ? [{ index, layer, next: 0 }] : [];
    });
    const count = parts.reduce((sum, part) => sum + part.layer.count, 0);
    const out: MappedDataset = {
        count,
        spotLon: new Float64Array(count),
        spotLat: new Float64Array(count),
        ringEast: new Float32Array(count),
        ringNorth: new Float32Array(count),
        layer: new Uint8Array(count),
        group: new Uint32Array(count),
        kind: new Uint8Array(count),
        row: new Uint32Array(count),
    };

    // A merge of lists each already in order; ties go to the module listed first.
    for (let j = 0; j < count; j++) {
        let pick = parts[0];
        for (const part of parts) {
            if (part.next >= part.layer.count) continue;
            if (
                pick.next >= pick.layer.count ||
                part.layer.ms[part.next] < pick.layer.ms[pick.next]
            ) {
                pick = part;
            }
        }
        const i = pick.next++;
        out.spotLon[j] = pick.layer.lon[i];
        out.spotLat[j] = pick.layer.lat[i];
        out.layer[j] = pick.index;
        out.group[j] = pick.layer.group[i];
        out.kind[j] = pick.layer.kind[i];
        out.row[j] = pick.layer.row[i];
    }

    pileUp(out);
    return out;
}

/**
 * Gather the marks that share a spot into piles, in place: each mark's spot
 * becomes its pile's, and it gets its place in the pile.
 */
function pileUp(mapped: MappedDataset): void {
    const piles: { lon: number; lat: number; n: number }[] = [];
    const ids = new Map<number, number>();
    for (let i = 0; i < mapped.count; i++) {
        // Both rounded coordinates shifted positive and packed into one exact
        // integer (under 2^53).
        const key =
            (Math.round(mapped.spotLat[i] / SPOT_DEGREES) + 900_000) * 3_600_001 +
            (Math.round(mapped.spotLon[i] / SPOT_DEGREES) + 1_800_000);
        let id = ids.get(key);
        if (id === undefined) {
            id = piles.length;
            ids.set(key, id);
            piles.push({ lon: mapped.spotLon[i], lat: mapped.spotLat[i], n: 0 });
        }
        const pile = piles[id];
        const k = pile.n++;
        const r = Math.sqrt(k);
        mapped.spotLon[i] = pile.lon;
        mapped.spotLat[i] = pile.lat;
        mapped.ringEast[i] = r * Math.cos(k * GOLDEN_ANGLE);
        mapped.ringNorth[i] = r * Math.sin(k * GOLDEN_ANGLE);
    }
}

/**
 * Where the marks at `indices` are drawn, written into `out` as [lon, lat]
 * pairs: each pile's sunflower `spacing` pixels to the step at the map's
 * deepest zoom, `MAPPED_MAX_ZOOM`, so neighbours sit `PILE_NEIGHBOUR` times
 * that apart there, and half as far at each zoom out. A mark drawn a touch
 * wider than that overlaps its neighbours and still shows.
 *
 * In Web Mercator a pixel spans the same longitude everywhere and cos(lat) of
 * it in latitude, so a pile stays round on screen at every latitude.
 */
export function layoutMarks(
    mapped: MappedDataset,
    spacing: number,
    indices: ArrayLike<number>,
    out: Float64Array
): void {
    const step = spacing * degreesPerPixel(MAPPED_MAX_ZOOM);
    for (let k = 0; k < indices.length; k++) {
        const i = indices[k];
        const lat = mapped.spotLat[i];
        out[k * 2] = mapped.spotLon[i] + mapped.ringEast[i] * step;
        out[k * 2 + 1] = lat + mapped.ringNorth[i] * step * Math.cos((lat * Math.PI) / 180);
    }
}

/**
 * What the map opens on: the 2nd to 98th percentile of every placed mark,
 * padded a tenth, so a far-off trip does not shrink the rest. Framed on the
 * spots themselves, before the piles spread round them.
 */
export function mappedBounds(placed: PlacedLayers): MapBounds | null {
    const layers = MAPPED_LAYERS.flatMap((name) => placed[name] ?? []);
    const n = layers.reduce((sum, layer) => sum + layer.count, 0);
    if (n === 0) return null;
    const lons = new Float64Array(n);
    const lats = new Float64Array(n);
    let offset = 0;
    for (const layer of layers) {
        lons.set(layer.lon, offset);
        lats.set(layer.lat, offset);
        offset += layer.count;
    }
    lons.sort();
    lats.sort();
    // Nearest rank, so a handful of marks is framed whole.
    const q = (values: Float64Array, p: number) => values[Math.round(p * (values.length - 1))];
    const minLon = q(lons, 0.02);
    const maxLon = q(lons, 0.98);
    const minLat = q(lats, 0.02);
    const maxLat = q(lats, 0.98);
    const padLon = (maxLon - minLon) * 0.1 || 0.01;
    const padLat = (maxLat - minLat) * 0.1 || 0.01;
    return [
        [minLon - padLon, minLat - padLat],
        [maxLon + padLon, maxLat + padLat],
    ];
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

/** The part of the map on screen, in degrees, as MapLibre gives it (west can pass -180). */
export interface ViewBounds {
    west: number;
    south: number;
    east: number;
    north: number;
}

export interface GroupTally {
    /** Place in the module's `groups`. */
    group: number;
    count: number;
}

export interface ViewTally {
    /** Marks in view. */
    count: number;
    /** Groups with a mark in view. */
    groups: number;
    /** The groups with the most marks in view, most first. */
    top: GroupTally[];
    /** Every other group in view: how many, and their marks together. */
    others: { groups: number; count: number };
}

/**
 * Count one module's marks in view, per group, and rank them. Read off the
 * spots before the piles spread: a few metres either way of the view's edge.
 *
 * @param view the bounds on screen; null counts every mark.
 * @param limit how many groups to rank.
 */
export function tallyInView(layer: PlacedLayer, view: ViewBounds | null, limit: number): ViewTally {
    const counts = new Uint32Array(layer.groups.length);
    const span = view ? view.east - view.west : 360;
    let count = 0;
    for (let i = 0; i < layer.count; i++) {
        if (view && span < 360) {
            const lat = layer.lat[i];
            if (lat < view.south || lat > view.north) continue;
            // East of the west edge by less than the span, the world's copies
            // included.
            const east = (((layer.lon[i] - view.west) % 360) + 360) % 360;
            if (east > span) continue;
        }
        counts[layer.group[i]]++;
        count++;
    }

    const present: number[] = [];
    for (let g = 0; g < counts.length; g++) if (counts[g] > 0) present.push(g);
    // Most marks first; ties by name, so the ranking does not depend on read order.
    present.sort((a, b) => counts[b] - counts[a] || (layer.groups[a] < layer.groups[b] ? -1 : 1));
    const top = present
        .slice(0, Math.max(0, limit))
        .map((group) => ({ group, count: counts[group] }));
    const ranked = top.reduce((sum, t) => sum + t.count, 0);
    return {
        count,
        groups: present.length,
        top,
        others: { groups: present.length - top.length, count: count - ranked },
    };
}

/**
 * Which colour slot each group on top wears. One already on top keeps its
 * slot, so moving the map does not repaint the marks that stay coloured; one
 * new to the top takes the first free slot, in its rank's order. Keyed by name,
 * so the colours hold when the rows are read again.
 *
 * @param top the names on top, most marks first.
 * @param previous the slots they wore before.
 * @param size how many slots there are (at least `top.length`).
 */
export function assignSlots(
    top: readonly string[],
    previous: ReadonlyMap<string, number>,
    size: number
): Map<string, number> {
    const next = new Map<string, number>();
    const taken = new Set<number>();
    for (const name of top) {
        const slot = previous.get(name);
        if (slot !== undefined && slot < size && !taken.has(slot)) {
            next.set(name, slot);
            taken.add(slot);
        }
    }
    let free = 0;
    for (const name of top) {
        if (next.has(name)) continue;
        while (taken.has(free)) free++;
        if (free >= size) break;
        next.set(name, free);
        taken.add(free);
    }
    return next;
}
