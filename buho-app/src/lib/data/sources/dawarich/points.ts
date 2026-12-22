import { haversineMeters } from '#lib/data/geo/haversine.ts';
import { inferredOffsetMinutes } from '#lib/data/geo/localOffset.ts';
import { MAX_ACCURACY_METERS, thinFixes } from '#lib/data/geo/phoneFixes.ts';
import { staySegment, trackSegments, type TrackFix } from '#lib/data/geo/trackSegments.ts';
import type { LocationSegment } from '#lib/types/positions.ts';
import type { RawDawarichPoint } from './types';

/**
 * Turning Dawarich's points into location segments.
 *
 * Dawarich keeps a bare series of positions: one every few seconds while the
 * phone moves, none while it rests. The visits and trips in its archive are its
 * own reading of that series, every one marked as a suggestion, so they are left
 * out and the series is cut here on its silences alone.
 */

/** A silence longer than this is the tracker at rest, not the next point of a trip. */
const SILENCE_MS = 5 * 60_000;
/**
 * How far apart the two ends of a silence can lie and still be one stay. A phone
 * at rest is only woken once it has gone some way, half a kilometre on iOS, so
 * the first point after a night at home is never at the door.
 */
const STAY_METERS = 1_000;
/**
 * The longest silence still read as a stay: a long weekend indoors. Past it, the
 * tracker was more likely off, and coming back to where it stopped proves nothing.
 */
const LONGEST_STAY_MS = 72 * 3_600_000;
/**
 * The longest silence still read as one leg of a trip: a train ride, a flight, a
 * tunnel. Past it, there is no telling when the move happened, so nothing is said.
 */
const LONGEST_LEG_MS = 3 * 3_600_000;

/** How the topic of a point brought in from a Google export starts. */
const GOOGLE_IMPORT = /^Google Maps/;

function numeric(value: unknown): number | null {
    if (typeof value === 'string' && value.trim() === '') return null;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

/**
 * One point as a fix, or null for one that is not kept:
 *
 * - **Imported from Google.** Filling Dawarich with an old Timeline is how most
 *   accounts start, and the copy has lost what the original says: the time of
 *   day it was there, and the places. The archive holds the original file too,
 *   which is then read as the Google Timeline export it is.
 * - **Impossible**, by Dawarich's own filter, or **too vague** to be drawn.
 */
export function readPoint(raw: unknown): TrackFix | null {
    if (!raw || typeof raw !== 'object') return null;
    const point = raw as RawDawarichPoint;
    if (point.anomaly === true) return null;
    if (typeof point.topic === 'string' && GOOGLE_IMPORT.test(point.topic)) return null;

    const accuracy = numeric(point.accuracy);
    if (accuracy != null && (accuracy < 0 || accuracy > MAX_ACCURACY_METERS)) return null;

    const seconds = numeric(point.timestamp);
    const lat = numeric(point.latitude);
    const lon = numeric(point.longitude);
    if (!seconds || lat == null || lon == null) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    // "No fix" reads as the middle of the Gulf of Guinea.
    if (lat === 0 && lon === 0) return null;

    const ms = seconds * 1000;
    const speed = numeric(point.velocity);
    const verticalAccuracy = numeric(point.vertical_accuracy);
    return {
        ms,
        lat,
        lon,
        distance: null,
        // Some trackers write 0 for a speed they never measured, so the leg says it.
        speed: speed != null && speed > 0 ? speed : null,
        altitude: verticalAccuracy != null && verticalAccuracy < 0 ? null : numeric(point.altitude),
        heartRate: null,
        cadence: null,
        offsetMinutes: inferredOffsetMinutes(ms, lon),
    };
}

/**
 * The trips and stays a series of fixes stands for.
 *
 * Every tracker of the account goes in the one series: they follow one person,
 * and two apps on the same phone would otherwise count each trip twice.
 */
export function fixSegments(fixes: TrackFix[]): LocationSegment[] {
    const segments: LocationSegment[] = [];
    let run: TrackFix[] = [];
    const endRun = () => {
        const track = trackSegments({
            source: 'dawarich',
            fixes: thinFixes(run),
            sport: null,
            // Each fix carries its own.
            offsetMinutes: 0,
        });
        for (const segment of track) segments.push(segment);
        run = [];
    };

    for (const fix of [...fixes].sort((a, b) => a.ms - b.ms)) {
        const last = run.at(-1);
        // The same point again, from another file of the drop.
        if (last && fix.ms === last.ms) continue;
        if (last && fix.ms - last.ms > SILENCE_MS) {
            const silence = fix.ms - last.ms;
            const near = haversineMeters(last, fix) < STAY_METERS;
            const stayed = near && silence <= LONGEST_STAY_MS;
            if (near || silence > LONGEST_LEG_MS) endRun();
            if (stayed) {
                segments.push(
                    staySegment({
                        source: 'dawarich',
                        startMs: last.ms,
                        endMs: fix.ms,
                        lat: last.lat,
                        lon: last.lon,
                        offsetMinutes: last.offsetMinutes ?? 0,
                    })
                );
            }
        }
        run.push(fix);
    }
    endRun();
    return segments;
}
