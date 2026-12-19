import type { DayRecord } from '#lib/data/queries/positionsQueries.ts';
import type {
    DayPoint,
    Outing,
    TrackPoint,
    ZoneHours,
} from '#lib/data/queries/positionsGuideQueries.ts';
import type { RawTimelineEntry } from '#lib/data/sources/googleTimeline/types.ts';
import type { DayMark } from '#lib/components/guide/DayLine.svelte';
import type { DayCurve } from '#lib/components/guide/DayCurves.svelte';
import type { RankedRow } from '#lib/components/guide/RankedBars.svelte';
import type { GuideSource } from '#lib/guideSources.ts';
import type { LocationSource } from '#lib/types/positions.ts';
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

/* --- one guide per source -------------------------------------------------------- */

/** The sources with a guide of their own, in the order the picker lists them. */
export const POSITIONS_SOURCES: GuideSource<LocationSource>[] = [
    {
        id: 'google-timeline',
        label: 'Google Timeline',
        title: 'Inside a Google Timeline export',
        seoTitle: 'Google Timeline export, explained point by point — Buho',
        description:
            'What a Google Maps Timeline export holds: visits, activities and the timelinePath points your phone recorded, read point by point, then day by day.',
        about: 'Google Maps Timeline export',
    },
    {
        id: 'garmin',
        label: 'Garmin',
        title: 'GPS tracks in a Garmin export',
        seoTitle: 'Garmin GPS tracks, explained point by point — Buho',
        description:
            'What the activity files of a Garmin export hold: a position every second or two while an activity runs, with heart rate and altitude, read point by point, then outing by outing.',
        about: 'Garmin Connect data export',
    },
    {
        id: 'strava',
        label: 'Strava',
        title: 'Inside a Strava archive',
        seoTitle: 'Strava archive, explained point by point — Buho',
        description:
            'What a Strava archive holds: one GPX, FIT or TCX file per activity, every point with its time, read point by point, then outing by outing.',
        about: 'Strava archive',
    },
    {
        id: 'arc',
        label: 'Arc',
        title: 'Inside an Arc Timeline export',
        seoTitle: 'Arc Timeline export, explained visit by visit — Buho',
        description:
            'What an Arc Timeline export holds: the visits and trips of every day, a location every few seconds, read sample by sample, then day by day.',
        about: 'Arc Timeline export',
    },
];

/* --- the files of recorded tracks ---------------------------------------------- */

/** FIT counts time from the last day of 1989, in UTC: its epoch, in Unix seconds. */
const FIT_EPOCH = 631_065_600;

/** Degrees as FIT stores them: 2³¹ semicircles make 180°. */
export const semicircles = (degrees: number) => Math.round((degrees * 2 ** 31) / 180);

/** A field and its value, padded so the values line up: a binary record, read out. */
const fieldLine = (key: string, value: string, note: string, indent = 1): RecordLine => ({
    value: `${'  '.repeat(indent)}${key.padEnd(18)} ${value}`,
    tone: 'plain',
    note,
});

/** The invented point every track listing shows: on the Seine, one March morning. */
const EXAMPLE_FIX = { lat: 48.8566, lon: 2.3522, at: Date.UTC(2024, 2, 14, 7, 2, 11) / 1000 };

/**
 * One record of a Garmin activity file, decoded: the fields as the FIT profile
 * names them, in the file's own units. No JSON punctuation: the file is binary.
 */
export function garminRecordListing(): RecordLine[] {
    const { lat, lon, at } = EXAMPLE_FIX;
    return [
        { value: 'record', tone: 'plain', note: 'One point, every second or two' },
        fieldLine('timestamp', String(at - FIT_EPOCH), 'Seconds since 31 December 1989, in UTC'),
        fieldLine('position_lat', String(semicircles(lat)), `${lat}° north, in semicircles`),
        fieldLine('position_long', String(semicircles(lon)), `${lon}° east`),
        fieldLine('enhanced_altitude', '35.2', 'Metres'),
        fieldLine('heart_rate', '141', 'Beats a minute'),
        fieldLine('enhanced_speed', '3.105', 'Metres a second: 11.2 km/h'),
    ];
}

/** One point of a GPX file, as Strava hands back a phone's recording: XML, one tag a line. */
export function gpxListing(): RecordLine[] {
    const { lat, lon, at } = EXAMPLE_FIX;
    const line = (value: string, note = ''): RecordLine => ({ value, tone: 'plain', note });
    return [
        line(
            `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">`,
            'One point, its place in degrees'
        ),
        line('  <ele>35.2</ele>', 'Altitude, in metres'),
        line(
            `  <time>${new Date(at * 1000).toISOString().replace('.000', '')}</time>`,
            'When, in UTC'
        ),
        line('  <extensions><gpxtpx:TrackPointExtension>', 'Room for what a sensor adds…'),
        line('    <gpxtpx:hr>141</gpxtpx:hr>', '…a heart rate'),
        line('  </gpxtpx:TrackPointExtension></extensions>'),
        line('</trkpt>'),
    ];
}

/**
 * One trip of an Arc export with one of its samples, as the JSON spells it.
 * Invented, in the app's own field names.
 */
export function arcItemListing(): RecordLine[] {
    const lines = jsonLines({
        isVisit: false,
        activityType: 'walking',
        startDate: '2024-03-14T07:02:11Z',
        endDate: '2024-03-14T07:19:40Z',
        samples: [
            {
                date: '2024-03-14T07:02:11Z',
                secondsFromGMT: 3600,
                movingState: 'moving',
                stepHz: 1.9,
                location: { latitude: 48.8566, longitude: 2.3522, horizontalAccuracy: 8 },
            },
        ],
    });
    const notes: Record<string, string> = {
        isVisit: 'A trip: false; a visit: true',
        activityType: 'How Arc names the trip',
        startDate: 'When it began…',
        endDate: '…and ended, in UTC',
        samples: 'Every sample the phone took',
        secondsFromGMT: 'The time zone, sample by sample',
        movingState: 'Moving or still',
        stepHz: 'Steps a second',
        horizontalAccuracy: 'How sure, in metres',
    };
    return lines.map((line) =>
        line.key && notes[line.key] ? { ...line, note: notes[line.key] } : line
    );
}

/* --- outings, days and curves ------------------------------------------------------- */

/** A sport as a label: "running" → "Running". */
export const sportLabel = (sport: string | null) =>
    sport ? sport.charAt(0).toUpperCase() + sport.slice(1) : 'No sport named';

/** The outing that covered the most ground. */
export function longestOuting(outings: Outing[]): Outing | null {
    return outings.reduce<Outing | null>(
        (best, outing) => (!best || outing.km > best.km ? outing : best),
        null
    );
}

/** Outings added up by sport, most kilometres first, as ranked rows. */
export function sportRows(outings: Outing[]): RankedRow[] {
    const totals = new Map<string, { sport: string | null; km: number; outings: number }>();
    for (const outing of outings) {
        const key = outing.sport ?? '';
        const total = totals.get(key) ?? { sport: outing.sport, km: 0, outings: 0 };
        total.km += outing.km;
        total.outings += 1;
        totals.set(key, total);
    }
    const ranked = [...totals.values()].sort((a, b) => b.km - a.km || b.outings - a.outings);
    const most = ranked[0]?.km ?? 0;
    return ranked.map((total) => ({
        id: total.sport ?? '',
        label: sportLabel(total.sport),
        detail: `${total.outings.toLocaleString()} ${total.outings === 1 ? 'outing' : 'outings'}`,
        figure: formatKm(total.km),
        share: most > 0 ? total.km / most : 0,
    }));
}

/** One day's fixes as curves: speed, heart rate, altitude, whichever the source recorded. */
export function trackCurves(points: TrackPoint[]): DayCurve[] {
    const moving = points.filter((point) => !point.stationary);
    const curve = (
        id: string,
        label: string,
        unit: string,
        read: (point: TrackPoint) => number | null
    ): DayCurve => ({
        id,
        label,
        unit,
        points: moving.flatMap((point) => {
            const value = read(point);
            return value === null ? [] : [{ minute: point.minute, value }];
        }),
    });
    return [
        curve('speed', 'Speed', 'km/h', (point) => point.kmh),
        curve('heart', 'Heart rate', 'bpm', (point) => point.heart),
        curve('altitude', 'Altitude', 'm', (point) => point.altitude),
    ].filter((one) => one.points.length > 1);
}

/** Kilometres per day, for the year strips. */
export const trackDailyKm = (days: Array<{ date: string; km: number }>): DayValue[] =>
    days.map((day) => ({ date: day.date, value: day.km }));

/** A day of fixes and visits: the one picked, or a full but ordinary one. */
export function trackFocusDay(days: Array<{ date: string; points: number }>): string | null {
    if (days.length === 0) return null;
    const ranked = [...days].sort((a, b) => a.points - b.points || (a.date < b.date ? -1 : 1));
    return ranked[Math.round(0.85 * (ranked.length - 1))].date;
}

/** Hours and minutes, the way a duration is read: "1 h 05", "42 min". */
export function formatDuration(seconds: number): string {
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes.toLocaleString()} min`;
    return `${Math.floor(minutes / 60).toLocaleString()} h ${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * A day of fixes and visits as marks on its line: a visit spans its stay, a
 * fix is a tick, each with what it was.
 */
export function trackMarks(points: TrackPoint[]): DayMark[] {
    return points.map((point, index) => ({
        id: String(index),
        start: point.minute,
        ...(point.stationary ? { end: Math.min(1440, point.minute + point.seconds / 60) } : {}),
        title: point.at.slice(11, 16),
        lines: point.stationary
            ? [`A visit, ${formatDuration(point.seconds)}`, geoString(point)]
            : [
                  geoString(point),
                  ...(point.kmh === null ? [] : [`${Math.round(point.kmh).toLocaleString()} km/h`]),
              ],
    }));
}
