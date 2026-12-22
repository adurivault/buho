import { haversineMeters } from './haversine';
import type { TrackFix } from './trackSegments';

/**
 * What a phone's own fixes need before they become a track: the wild ones left
 * out, and the rest thinned.
 */

/**
 * The widest error a fix can claim and still be drawn. Past it the phone is
 * guessing from cell towers, and the point lands blocks away from the road.
 */
export const MAX_ACCURACY_METERS = 100;

/** A trip keeps a fix when this long has passed since the last one kept… */
export const THIN_SECONDS = 30;
/** …or when it has moved this far from it, so fast trips keep their bends. */
const THIN_METERS = 200;

/**
 * One fix per {@link THIN_SECONDS} or per {@link THIN_METERS}, whichever comes
 * first, plus the trip's two ends — so it still starts where the last stay
 * ended and stops where the next one begins.
 */
export function thinFixes(fixes: TrackFix[]): TrackFix[] {
    if (fixes.length <= 2) return fixes;
    const kept = [fixes[0]];
    for (let i = 1; i < fixes.length - 1; i++) {
        const fix = fixes[i];
        const last = kept[kept.length - 1];
        if (fix.ms - last.ms >= THIN_SECONDS * 1000 || haversineMeters(last, fix) >= THIN_METERS) {
            kept.push(fix);
        }
    }
    kept.push(fixes[fixes.length - 1]);
    return kept;
}
