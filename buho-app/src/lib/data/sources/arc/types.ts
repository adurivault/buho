/* Arc's JSON export as it arrives, before `segments.ts` turns it into `LocationSegment`s. */

/** A point as Arc writes it, in degrees. */
export interface RawArcCoordinate {
    latitude?: number;
    longitude?: number;
}

/** The phone's fix behind a sample: Core Location's reading, as recorded. */
export interface RawArcLocation extends RawArcCoordinate {
    /** UTC, e.g. "2025-03-14T07:42:10Z". */
    timestamp?: string;
    altitude?: number;
    /** Metres; negative when the fix has no horizontal position at all. */
    horizontalAccuracy?: number;
    /** Metres; negative when the altitude is not valid. */
    verticalAccuracy?: number;
    /** Metres per second; negative when not measured. */
    speed?: number;
    course?: number;
}

/** One reading of the phone: a fix and the motion around it, every few seconds. */
export interface RawArcSample {
    sampleId?: string;
    /** UTC instant, e.g. "2025-03-14T07:42:10Z". */
    date?: string;
    /** The phone's offset from UTC at that instant, in seconds. */
    secondsFromGMT?: number;
    /** Null when the phone took no fix, e.g. while asleep. */
    location?: RawArcLocation | null;
    movingState?: string;
    recordingState?: string;
}

/**
 * One stretch of the timeline: a visit to one place, or a trip between two.
 * Each carries the samples recorded during it.
 */
export interface RawArcItem {
    itemId?: string;
    isVisit?: boolean;
    /** UTC, e.g. "2025-03-14T07:42:10Z". */
    startDate?: string;
    endDate?: string;
    /** Set on deleted items, in the exports that keep them. */
    deleted?: boolean;
    /** Trips only: 'walking', 'cycling', 'car', … or 'bogus' for junk. */
    activityType?: string;
    /** Visits only: where the stay was, as Arc settled it. */
    center?: RawArcCoordinate;
    /** Visits only, once the user or Arc named the place. */
    place?: { placeId?: string; center?: RawArcCoordinate };
    placeId?: string;
    previousItemId?: string;
    nextItemId?: string;
    samples?: RawArcSample[];
}
