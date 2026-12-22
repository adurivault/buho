/* Dawarich's points as its two exports write them, before `points.ts` turns them into `LocationSegment`s. */

/** A number, or the text of one: which it is changes with the field and the export. */
type Numeric = number | string | null;

/**
 * One position a tracker sent, or an import brought in. Both exports carry some
 * thirty fields; these are the ones read. The address Dawarich looked up for the
 * point, the Wi-Fi it was on and the battery it had left are among the others.
 */
export interface RawDawarichPoint {
    /** Unix seconds: the instant, with nothing to say what time it was there. */
    timestamp?: Numeric;
    latitude?: Numeric;
    longitude?: Numeric;
    /** Metres. */
    accuracy?: Numeric;
    altitude?: Numeric;
    /** Metres; negative when the altitude is not valid. */
    vertical_accuracy?: Numeric;
    /** Metres per second, whatever the tracker sent; negative when not measured. */
    velocity?: Numeric;
    /** Set by Dawarich on a point its own filter judged impossible. */
    anomaly?: boolean | null;
    /** What brought the point in, for some trackers and every Google import. */
    topic?: string | null;
}

/** A feature of the GeoJSON export: the same point, under `properties`. */
export interface RawDawarichFeature {
    properties?: RawDawarichPoint | null;
}
