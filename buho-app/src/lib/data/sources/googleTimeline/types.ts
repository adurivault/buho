/* The Google Timeline export as it arrives, before `parse.ts` turns it into `LocationSegment`s. */

/*
 * Two phones, two files. They hold the same entries, spelled differently:
 *
 *                 iPhone, location-history.json      Android, Timeline.json
 *   the file      a bare array                       `semanticSegments`, beside the raw signals
 *   a position    "geo:48.8566,2.3522"               { latLng: "48.8566°, 2.3522°" }
 *   a path point  minutes after the path began       a time of its own
 *   a place id    placeID                            placeId
 *   a label       "in passenger vehicle", "Home"     "IN_PASSENGER_VEHICLE", "HOME"
 */

/** A position: iPhone's `"geo:lat,lon"`, or Android's `"lat°, lon°"`, wrapped or not. */
export type RawPosition = string | { latLng?: string };

/**
 * What every entry may carry. Only Android writes the offset, in minutes, and
 * only on visits and activities: its paths have none.
 */
interface RawEntryTimes {
    startTime: string;
    endTime: string;
    startTimeTimezoneUtcOffsetMinutes?: number;
}

/** visit entry: a stationary stay at a place. */
export interface RawVisitEntry extends RawEntryTimes {
    visit: {
        topCandidate?: {
            placeLocation?: RawPosition;
            placeID?: string;
            placeId?: string;
            semanticType?: string;
        };
    };
}

/** activity entry: a single move between two points. */
export interface RawActivityEntry extends RawEntryTimes {
    activity: {
        start?: RawPosition;
        end?: RawPosition;
        distanceMeters?: string | number; // a string on an iPhone
        topCandidate?: {
            type?: string;
        };
    };
}

/** timelinePath entry: a series of points, each with its moment. */
export interface RawTimelinePathEntry extends RawEntryTimes {
    timelinePath: Array<{
        point?: RawPosition;
        durationMinutesOffsetFromStartTime?: string; // iPhone: numeric, serialized as a string
        time?: string; // Android
    }>;
}

export type RawTimelineEntry =
    RawVisitEntry | RawActivityEntry | RawTimelinePathEntry | Record<string, unknown>; // timelineMemory and anything else: ignored
