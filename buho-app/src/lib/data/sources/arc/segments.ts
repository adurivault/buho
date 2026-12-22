import type { LocationSegment } from '#lib/types/positions.ts';
import { MAX_ACCURACY_METERS, thinFixes } from '#lib/data/geo/phoneFixes.ts';
import { staySegment, trackSegments, type TrackFix } from '#lib/data/geo/trackSegments.ts';
import type { RawArcCoordinate, RawArcItem, RawArcSample } from './types';

/**
 * Turning Arc's timeline items into location segments.
 *
 * Arc divides a life into visits and the trips between them, and keeps every
 * sample the phone took along the way — one every second or two while moving.
 * A visit becomes one stationary segment, as a Google Timeline visit does. A
 * trip becomes a track, as a watch's activity does, but thinned: at full rate
 * a few years of Arc is millions of rows, more than the explorer can hold, and
 * a point every thirty seconds draws the same route.
 */

/**
 * Arc's activity names, in the vocabulary the `activity_type` column already
 * speaks.
 *
 * The column is shared with Google Timeline's "in passenger vehicle" and
 * Garmin's "cycling", and the explorer buckets it by string: Arc's "car" left as
 * is would never be counted as driving. Names both vocabularies already share —
 * walking, running, cycling — need no entry.
 */
const ACTIVITY_NAMES: Record<string, string> = {
    car: 'in passenger vehicle',
    taxi: 'in passenger vehicle',
    motorcycle: 'motorcycling',
    bus: 'in bus',
    train: 'in train',
    tram: 'in tram',
    metro: 'in subway',
    cablecar: 'in cable car',
    funicular: 'in funicular',
    airplane: 'flying',
};

/** 'car' → 'in passenger vehicle'; anything else lowercased, 'inlineSkating' → 'inline skating'. */
export function activityName(raw: string | undefined): string | null {
    if (!raw) return null;
    const mapped = ACTIVITY_NAMES[raw.toLowerCase()];
    if (mapped) return mapped;
    return raw.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/** The offset carried from item to item, for the few that hold no sample to read it from. */
export interface OffsetCursor {
    /** Minutes east of UTC, as last seen on a sample. */
    offsetMinutes: number;
}

const isNumber = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);

function instant(iso: string | undefined): number | null {
    if (typeof iso !== 'string') return null;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
}

function coordinate(point: RawArcCoordinate | undefined): { lat: number; lon: number } | null {
    if (!point || !isNumber(point.latitude) || !isNumber(point.longitude)) return null;
    const { latitude: lat, longitude: lon } = point;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    // Core Location's "no fix" reads as the middle of the Gulf of Guinea.
    if (lat === 0 && lon === 0) return null;
    return { lat, lon };
}

function offsetOf(sample: RawArcSample): number | null {
    return isNumber(sample.secondsFromGMT) ? sample.secondsFromGMT / 60 : null;
}

/** The samples a trip can be drawn from, oldest first, each with its own offset. */
export function readFixes(samples: RawArcSample[], fallbackOffset: number): TrackFix[] {
    const fixes: TrackFix[] = [];
    for (const sample of samples) {
        const location = sample.location;
        if (!location) continue;
        const accuracy = location.horizontalAccuracy;
        if (isNumber(accuracy) && (accuracy < 0 || accuracy > MAX_ACCURACY_METERS)) continue;
        const point = coordinate(location);
        const ms = instant(sample.date) ?? instant(location.timestamp);
        if (!point || ms == null) continue;
        fixes.push({
            ms,
            lat: point.lat,
            lon: point.lon,
            distance: null,
            speed: isNumber(location.speed) && location.speed >= 0 ? location.speed : null,
            altitude:
                isNumber(location.altitude) &&
                isNumber(location.verticalAccuracy) &&
                location.verticalAccuracy >= 0
                    ? location.altitude
                    : null,
            heartRate: null,
            cadence: null,
            offsetMinutes: offsetOf(sample) ?? fallbackOffset,
        });
    }
    fixes.sort((a, b) => a.ms - b.ms);
    return fixes;
}

/** Where a visit was: Arc's own centre for it, else its place's, else the fixes' mean. */
function visitPoint(item: RawArcItem, fixes: TrackFix[]): { lat: number; lon: number } | null {
    const settled = coordinate(item.center) ?? coordinate(item.place?.center);
    if (settled) return settled;
    if (fixes.length === 0) return null;
    let lat = 0;
    let lon = 0;
    for (const fix of fixes) {
        lat += fix.lat;
        lon += fix.lon;
    }
    return { lat: lat / fixes.length, lon: lon / fixes.length };
}

/**
 * The segments one timeline item stands for. Items that stand for nothing yield
 * none:
 *
 * - **No duration.** Arc leaves behind visit fragments a few samples long that
 *   start and end on the same second, linked to nothing — thousands in a busy
 *   month. A point with no time behind it would only take time from the real
 *   visit around it.
 * - **Bogus.** Arc's own label for a trip that was GPS noise.
 * - **Deleted.** Kept by some exports, and gone from the user's timeline.
 */
export function itemSegments(raw: unknown, cursor: OffsetCursor): LocationSegment[] {
    if (!raw || typeof raw !== 'object') return [];
    const item = raw as RawArcItem;
    const samples = Array.isArray(item.samples) ? item.samples : [];

    // The item's own offset, read off its first sample that states one, and
    // carried on for the next item that has none.
    const firstOffset = samples.map(offsetOf).find((offset) => offset != null);
    if (firstOffset != null) cursor.offsetMinutes = firstOffset;
    const offset = cursor.offsetMinutes;

    const startMs = instant(item.startDate);
    const endMs = instant(item.endDate);
    if (startMs == null || endMs == null || endMs <= startMs) return [];
    if (item.deleted === true || item.activityType === 'bogus') return [];

    const fixes = readFixes(samples, offset);

    if (item.isVisit === true) {
        const point = visitPoint(item, fixes);
        if (!point) return [];
        return [
            staySegment({
                source: 'arc',
                startMs,
                endMs,
                offsetMinutes: offset,
                ...point,
                placeId: item.placeId ?? item.place?.placeId ?? null,
            }),
        ];
    }

    // A trip, and Arc's "stationary" ones among them: a pause between two
    // visits too short to be a visit itself. Kept as the track it is, under
    // the name Arc gave it, so the Activity filter can set it aside.
    return trackSegments({
        source: 'arc',
        fixes: thinFixes(fixes),
        sport: activityName(item.activityType),
        offsetMinutes: offset,
    });
}
