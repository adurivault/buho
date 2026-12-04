/**
 * Spotify Mapped: every track ever played, as a dot where you were when it
 * started, coloured by artist.
 *
 * Plays carry no coordinates. Each one is placed as the replay places its
 * marks (`trackLocator`): on its own day's track, at its minute. A play on a
 * day with no track has nowhere to go and is left out.
 *
 * Hours of music played in one place would land on one spot and draw as one
 * dot. So that every play keeps its own, the plays that share a spot spread
 * out round it in a sunflower — the first on the spot, each next one a little
 * further out — a few metres apart, so the pile is only seen as a disc once
 * the map is zoomed in on it.
 *
 * Which artists wear a colour is the view's to say: the ones with the most
 * plays in it (`tallyInView`), each keeping its colour while it stays among
 * them (`assignSlots`).
 *
 * Pure (no DB, no DOM): `ListeningMap.svelte` draws it.
 */
import type { MapBounds } from '#lib/visualizations/locationMapData.ts';
import { samplePos, type DayTrack } from '#lib/visualizations/dayRaceData.ts';
import { trackLocator, type TrackSpot } from './replay';

/** The plays as `getMappedPlays` reads them, oldest first. */
export interface MappedPlayRows {
    numRows: number;
    /** Wall-clock instant the play started, epoch ms (stored timestamps are naive-as-UTC). */
    ms: ArrayLike<number | bigint>;
    artist: ArrayLike<string | null>;
    track: ArrayLike<string | null>;
}

/** Metres between two neighbours of a pile. */
export const SPREAD_METERS = 3;
/** Plays closer than this, in degrees (about 11 m), count as one spot. */
const SPOT_DEGREES = 1e-4;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const METERS_PER_DEGREE = 111_320;

export interface MappedDataset {
    /** Plays placed, in the order they were played. */
    count: number;
    /** Where each one is drawn, pile spread included. */
    lon: Float64Array;
    lat: Float64Array;
    /** Its artist, as a place in `artists`. */
    artist: Uint32Array;
    /** Its row in the plays, for the names the tooltip shows. */
    row: Uint32Array;
    /** Every artist with a play on the map, in the order they were first played. */
    artists: string[];
    bounds: MapBounds | null;
}

/** Place every play on its day's track and spread the piles. */
export function buildMapped(tracks: DayTrack[], rows: MappedPlayRows): MappedDataset {
    const locate = trackLocator(tracks);
    const spot: TrackSpot = { track: 0, minute: 0 };
    const at: [number, number] = [0, 0];

    const n = rows.numRows;
    const lon = new Float64Array(n);
    const lat = new Float64Array(n);
    const row = new Uint32Array(n);
    const artist = new Uint32Array(n);
    const ids = new Map<string, number>();
    const artists: string[] = [];

    let count = 0;
    for (let i = 0; i < n; i++) {
        const name = rows.artist[i];
        if (!name) continue;
        if (!locate(Number(rows.ms[i]), spot)) continue;
        samplePos(tracks[spot.track], spot.minute, at);

        let id = ids.get(name);
        if (id === undefined) {
            id = artists.length;
            ids.set(name, id);
            artists.push(name);
        }
        lon[count] = at[0];
        lat[count] = at[1];
        row[count] = i;
        artist[count] = id;
        count++;
    }

    const placedLon = lon.subarray(0, count);
    const placedLat = lat.subarray(0, count);
    // Framed on the spots themselves, before the piles spread round them.
    const bounds = percentileBounds(placedLon, placedLat);
    spreadPiles(placedLon, placedLat);

    return {
        count,
        lon: placedLon,
        lat: placedLat,
        artist: artist.subarray(0, count),
        row: row.subarray(0, count),
        artists,
        bounds,
    };
}

/**
 * Spread the points that share a spot round it, in place: the first stays on
 * it, the k-th goes `spacing * sqrt(k)` metres out at k golden angles, which
 * packs them evenly into a disc whatever their number.
 */
export function spreadPiles(
    lon: Float64Array,
    lat: Float64Array,
    spacing: number = SPREAD_METERS
): void {
    const piles = new Map<number, { lon: number; lat: number; k: number }>();
    for (let i = 0; i < lon.length; i++) {
        // Both rounded coordinates shifted positive and packed into one exact
        // integer (under 2^53).
        const key =
            (Math.round(lat[i] / SPOT_DEGREES) + 900_000) * 3_600_001 +
            (Math.round(lon[i] / SPOT_DEGREES) + 1_800_000);
        const pile = piles.get(key);
        if (!pile) {
            piles.set(key, { lon: lon[i], lat: lat[i], k: 1 });
            continue;
        }
        const k = pile.k++;
        const r = spacing * Math.sqrt(k);
        const angle = k * GOLDEN_ANGLE;
        const perLon = METERS_PER_DEGREE * Math.cos((pile.lat * Math.PI) / 180);
        lat[i] = pile.lat + (r * Math.sin(angle)) / METERS_PER_DEGREE;
        lon[i] = pile.lon + (r * Math.cos(angle)) / perLon;
    }
}

/** The 2nd to 98th percentile of the points, padded a tenth: a far-off trip does not shrink the rest. */
function percentileBounds(lon: Float64Array, lat: Float64Array): MapBounds | null {
    if (lon.length === 0) return null;
    const lons = Float64Array.from(lon).sort();
    const lats = Float64Array.from(lat).sort();
    // Nearest rank, so a handful of plays is framed whole.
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

export interface ArtistTally {
    /** Place in `MappedDataset.artists`. */
    artist: number;
    plays: number;
}

export interface ViewTally {
    /** Plays in view. */
    plays: number;
    /** Artists with a play in view. */
    artists: number;
    /** The artists with the most plays in view, most first. */
    top: ArtistTally[];
    /** Every other artist in view: how many, and their plays together. */
    others: { artists: number; plays: number };
}

/**
 * Count the plays in view, per artist, and rank them.
 *
 * @param view the bounds on screen; null counts every play.
 * @param limit how many artists to rank.
 */
export function tallyInView(
    mapped: MappedDataset,
    view: ViewBounds | null,
    limit: number
): ViewTally {
    const counts = new Uint32Array(mapped.artists.length);
    const span = view ? view.east - view.west : 360;
    let plays = 0;
    for (let i = 0; i < mapped.count; i++) {
        if (view && span < 360) {
            const lat = mapped.lat[i];
            if (lat < view.south || lat > view.north) continue;
            // East of the west edge by less than the span, the world's copies
            // included.
            const east = (((mapped.lon[i] - view.west) % 360) + 360) % 360;
            if (east > span) continue;
        }
        counts[mapped.artist[i]]++;
        plays++;
    }

    const present: number[] = [];
    for (let a = 0; a < counts.length; a++) if (counts[a] > 0) present.push(a);
    // Most plays first; ties by name, so the ranking does not depend on read order.
    present.sort(
        (a, b) => counts[b] - counts[a] || (mapped.artists[a] < mapped.artists[b] ? -1 : 1)
    );
    const top = present
        .slice(0, Math.max(0, limit))
        .map((artist) => ({ artist, plays: counts[artist] }));
    const ranked = top.reduce((sum, t) => sum + t.plays, 0);
    return {
        plays,
        artists: present.length,
        top,
        others: { artists: present.length - top.length, plays: plays - ranked },
    };
}

/**
 * Which colour slot each artist on top wears. One already on top keeps its
 * slot, so moving the map does not repaint the dots that stay coloured; one
 * new to the top takes the first free slot, in its rank's order. Keyed by name,
 * so the colours hold when the plays are read again.
 *
 * @param top the names on top, most plays first.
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
