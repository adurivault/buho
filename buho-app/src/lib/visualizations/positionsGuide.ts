import type { DayRecord } from '#lib/data/queries/positionsQueries.ts';
import type { DayPoint, ZoneHours } from '#lib/data/queries/positionsGuideQueries.ts';
import type { RawTimelineEntry } from '#lib/data/sources/googleTimeline/types.ts';
import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { DayValue } from './d3/yearStrips';
import { jsonLines, type RecordLine } from './jsonListing';
import { buildPathHierarchy, type PathLevel, type SunburstNode } from './sunburstHierarchy';

/**
 * What the Timeline guide works out before drawing, as plain functions over
 * plain rows, so each figure its prose quotes can be tested.
 */

/**
 * A morning, as the phone writes it: a night at home, a ride to work, and the
 * points recorded on the way. Invented: the place id is nobody's, and the
 * coordinates are the ones the parser's own fixture uses.
 */
export const EXAMPLE_ENTRIES: RawTimelineEntry[] = [
    {
        startTime: '2024-03-01T00:00:00.000+01:00',
        endTime: '2024-03-01T08:30:00.000+01:00',
        visit: {
            topCandidate: {
                placeLocation: 'geo:48.856600,2.352200',
                placeID: 'ChIJq1Xw9mZv5kcRbT2sY0hP4aE',
                semanticType: 'Home',
            },
        },
    },
    {
        startTime: '2024-03-01T08:30:00.000+01:00',
        endTime: '2024-03-01T09:00:00.000+01:00',
        activity: {
            start: 'geo:48.856600,2.352200',
            end: 'geo:48.869800,2.307900',
            distanceMeters: '3600',
            topCandidate: { type: 'cycling' },
        },
    },
    {
        startTime: '2024-03-01T07:30:00.000Z',
        endTime: '2024-03-01T08:00:00.000Z',
        timelinePath: [
            { point: 'geo:48.856600,2.352200', durationMinutesOffsetFromStartTime: '0' },
            { point: 'geo:48.862000,2.330000', durationMinutesOffsetFromStartTime: '15' },
            { point: 'geo:48.869800,2.307900', durationMinutesOffsetFromStartTime: '30' },
        ],
    },
];

type EntryKind = 'visit' | 'activity' | 'timelinePath';

function kindOf(entry: RawTimelineEntry): EntryKind | null {
    if ('visit' in entry) return 'visit';
    if ('activity' in entry) return 'activity';
    if ('timelinePath' in entry) return 'timelinePath';
    return null;
}

/** What to say beside a line, by the kind of entry it is in. First mention only. */
const NOTES: Record<EntryKind, Record<string, string>> = {
    visit: {
        startTime: 'Local time, with its offset',
        visit: 'A stay, as Google reads it',
        placeLocation: 'Where: geo:latitude,longitude',
        placeID: "Google's id. No name, no address",
        semanticType: "Google's label for the place",
    },
    activity: {
        startTime: 'Local time again',
        activity: 'A move, as Google reads it',
        start: 'Where it began',
        end: 'Where it ended',
        distanceMeters: "Length of Google's route",
        type: 'How Google thinks you moved',
    },
    timelinePath: {
        startTime: 'UTC: the Z means no offset',
        timelinePath: 'What the phone measured',
        point: 'One position: one tick on the day',
        durationMinutesOffsetFromStartTime: 'Minutes after startTime',
    },
};

/**
 * Entries as one listing: a list, each entry opened and closed, a note beside
 * the lines worth one. Visits and activities are faded: they are Google's
 * reading of the points, which this guide leaves aside.
 */
export function timelineListing(entries: RawTimelineEntry[]): RecordLine[] {
    const lines: RecordLine[] = [{ value: '[' }];
    entries.forEach((entry, index) => {
        const kind = kindOf(entry);
        if (!kind) return;
        const said = new Set<string>();
        for (const line of jsonLines(entry, { indent: 1, comma: index < entries.length - 1 })) {
            const note = line.key !== undefined ? NOTES[kind][line.key] : undefined;
            if (note && line.key && !said.has(line.key)) {
                said.add(line.key);
                line.note = note;
            }
            line.muted = kind !== 'timelinePath';
            lines.push(line);
        }
    });
    lines.push({ value: ']' });
    return lines;
}

/**
 * The whole file, folded: one line per kind of entry, each counted when there
 * is an export, the visits and activities faded as everywhere in the guide.
 */
export function fileOutline(
    counts: { visits: number; activities: number; pathPoints: number } | null
): RecordLine[] {
    const n = (value: number) => value.toLocaleString();
    return [
        { value: '[' },
        {
            indent: 1,
            value: '{ "startTime": "…", "endTime": "…", "visit": { … } },',
            tone: 'plain',
            muted: true,
            note: counts ? `${n(counts.visits)} visits` : 'Visits',
        },
        {
            indent: 1,
            value: '{ "startTime": "…", "endTime": "…", "activity": { … } },',
            tone: 'plain',
            muted: true,
            note: counts ? `${n(counts.activities)} activities` : 'Activities',
        },
        {
            indent: 1,
            value: '{ "startTime": "…", "endTime": "…", "timelinePath": [ … ] },',
            tone: 'plain',
            note: counts ? `${n(counts.pathPoints)} points, inside paths` : 'Paths of points',
        },
        { indent: 1, value: '…', tone: 'plain', note: 'And so on, in time order' },
        { value: ']' },
    ];
}

/** Zone levels as the Explorer's sunburst keys them. */
export const ZONE_KEY_BY_DEPTH: Record<number, string> = {
    1: 'country',
    2: 'region',
    3: 'department',
    4: 'nearest_city',
};

export const ZONE_OTHER_LABELS = [
    'Other countries',
    'Other regions',
    'Other departments',
    'Other towns',
];

/**
 * The time per zone as the sunburst's tree: country, then region, department
 * and town where attribution found one. A missing level is skipped, so a town
 * abroad hangs straight under its country.
 */
export function zoneTree(rows: ZoneHours[]): SunburstNode {
    const known = (name: string | null) => (name && name !== 'Unknown' ? name : null);
    return buildPathHierarchy(
        rows.map((row) => {
            const levels: PathLevel[] = [{ name: row.country, key: 'country' }];
            const region = known(row.region);
            const department = known(row.department);
            const city = known(row.city);
            if (region) levels.push({ name: region, key: 'region' });
            if (department) levels.push({ name: department, key: 'department' });
            if (city) levels.push({ name: city, key: 'nearest_city' });
            return { levels, value: row.hours };
        }),
        'All places'
    );
}

/** Hours as a reader takes them in: "45 min", "6.5 h", "1,240 h". */
export function formatHours(hours: number): string {
    if (hours < 1) return `${Math.round(hours * 60).toLocaleString()} min`;
    if (hours < 10) return `${(Math.round(hours * 10) / 10).toLocaleString()} h`;
    return `${Math.round(hours).toLocaleString()} h`;
}

/* --- days --------------------------------------------------------------- */

/** Kilometres per day, for the year strips. */
export function dailyKm(days: DayRecord[]): DayValue[] {
    return days.map((day) => ({ date: day.day, value: day.kmTraveled }));
}

/** The day that covered the most ground. */
export function longestDay(days: DayRecord[]): DayRecord | null {
    return days.reduce<DayRecord | null>(
        (best, day) => (!best || day.kmTraveled > best.kmTraveled ? day : best),
        null
    );
}

/**
 * The day the guide opens on: a full one, but not the record. The busiest day
 * of a history is usually a one-off (a flight, a road trip); one near the top
 * of the ordinary ones reads better and still has plenty to show.
 */
export function focusDay(days: DayRecord[]): string | null {
    const pool = days.filter((day) => day.segmentCount > 0 && day.kmTraveled > 0);
    if (pool.length === 0) return days[days.length - 1]?.day ?? null;
    const ranked = [...pool].sort(
        (a, b) => a.segmentCount - b.segmentCount || (a.day < b.day ? -1 : 1)
    );
    return ranked[Math.round(0.85 * (ranked.length - 1))].day;
}

/** The day before or after, among the days there are. */
export function stepDay(days: string[], current: string | null, step: 1 | -1): string | null {
    if (days.length === 0) return null;
    const index = current ? days.indexOf(current) : -1;
    if (index < 0) return days[step > 0 ? 0 : days.length - 1];
    return days[Math.max(0, Math.min(days.length - 1, index + step))];
}

/** A point in the file's own spelling: `geo:45.760000,4.835000`. */
export function geoString(point: { lat: number; lon: number }): string {
    return `geo:${point.lat.toFixed(6)},${point.lon.toFixed(6)}`;
}

/** Kilometres from the first point of the day up to each one. */
export function runningKm(points: DayPoint[]): number[] {
    let metres = 0;
    return points.map((point, index) => {
        if (index > 0) metres += points[index - 1].meters ?? 0;
        return metres / 1000;
    });
}

/** A tick per point, read out as the time, the place in the file's spelling, and the distance so far. */
export function pointMarks(points: DayPoint[]): DayMark[] {
    const km = runningKm(points);
    return points.map((point, index) => ({
        id: String(index),
        start: point.minute,
        title: point.at.slice(11, 16),
        lines: [
            geoString(point),
            ...(point.city ? [point.city] : []),
            `${formatKm(km[index])} so far`,
        ],
    }));
}

/** The day's distance: every leg between two points, added up. */
export function dayKm(points: DayPoint[]): number {
    return points.reduce((sum, point) => sum + (point.meters ?? 0), 0) / 1000;
}

/** Kilometres, rounded the way a distance is read. */
export function formatKm(km: number): string {
    if (km < 10) return `${(Math.round(km * 10) / 10).toLocaleString()} km`;
    return `${Math.round(km).toLocaleString()} km`;
}
