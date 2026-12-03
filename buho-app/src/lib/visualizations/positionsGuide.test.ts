import { describe, expect, it } from 'vitest';
import type { DayRecord } from '#lib/data/queries/positionsQueries.ts';
import type { DayPoint } from '#lib/data/queries/positionsGuideQueries.ts';
import { parseTimelineData } from '#lib/data/sources/googleTimeline/parse.ts';
import {
    EXAMPLE_ENTRIES,
    dailyKm,
    dayKm,
    fileOutline,
    focusDay,
    formatHours,
    formatKm,
    geoString,
    longestDay,
    pointMarks,
    runningKm,
    stepDay,
    timelineListing,
    zoneTree,
} from './positionsGuide';

describe('the example entries', () => {
    it('are a Timeline the parser reads: a visit, a move, the path along it', () => {
        const segments = parseTimelineData(EXAMPLE_ENTRIES);
        expect(segments.filter((s) => s.segmentType === 'stationary')).toHaveLength(1);
        expect(segments.filter((s) => s.activityType === 'cycling')).toHaveLength(1);
        // The path is in UTC; the parser puts it back on the ride's local clock.
        const path = segments.filter((s) => s.segmentType === 'moving' && !s.activityType);
        expect(path).toHaveLength(3);
        expect(path[0].timestamp.slice(11, 16)).toBe('08:30');
    });
});

describe('timelineListing', () => {
    const lines = timelineListing(EXAMPLE_ENTRIES);

    it('opens and closes the list, with a comma between entries and none after the last', () => {
        expect(lines[0].value).toBe('[');
        expect(lines[lines.length - 1].value).toBe(']');
        const closings = lines.filter((line) => line.value === '}' && line.indent === 1);
        expect(closings.map((line) => line.comma)).toEqual([true, true, false]);
    });

    it("fades Google's visits and activities, and keeps the points plain", () => {
        const placeId = lines.find((line) => line.key === 'placeID')!;
        const type = lines.find((line) => line.key === 'type')!;
        const point = lines.find((line) => line.key === 'point')!;
        expect(placeId.muted).toBe(true);
        expect(type.muted).toBe(true);
        expect(point.muted).toBe(false);
    });

    it('notes a field once per entry, where it first appears', () => {
        const points = lines.filter((line) => line.key === 'point');
        expect(points).toHaveLength(3);
        expect(points.map((line) => Boolean(line.note))).toEqual([true, false, false]);
        const starts = lines.filter((line) => line.key === 'startTime').map((line) => line.note);
        expect(starts).toEqual([
            'Local time, with its offset',
            'Local time again',
            'UTC: the Z means no offset',
        ]);
    });
});

describe('days', () => {
    const day = (date: string, km: number, segmentCount = 10) =>
        ({ day: date, kmTraveled: km, segmentCount }) as DayRecord;

    it('give one value per day, and the one that went furthest', () => {
        const days = [day('2024-03-01', 12), day('2024-03-02', 340), day('2024-03-03', 0)];
        expect(dailyKm(days)).toEqual([
            { date: '2024-03-01', value: 12 },
            { date: '2024-03-02', value: 340 },
            { date: '2024-03-03', value: 0 },
        ]);
        expect(longestDay(days)?.day).toBe('2024-03-02');
        expect(longestDay([])).toBeNull();
    });

    it('open on a full day, short of the record', () => {
        const days = Array.from({ length: 21 }, (_, i) =>
            day(`2024-03-${String(i + 1).padStart(2, '0')}`, 5, i * 10)
        );
        // 85% of the way up the ranking, not the busiest of all.
        expect(focusDay(days)).toBe('2024-03-18');
        expect(focusDay([])).toBeNull();
    });

    it('step back and forth among the days there are', () => {
        const list = ['2024-03-01', '2024-03-04', '2024-03-09'];
        expect(stepDay(list, '2024-03-04', 1)).toBe('2024-03-09');
        expect(stepDay(list, '2024-03-04', -1)).toBe('2024-03-01');
        expect(stepDay(list, '2024-03-09', 1)).toBe('2024-03-09');
        expect(stepDay(list, null, -1)).toBe('2024-03-09');
    });
});

describe('one day of points', () => {
    const point = (
        minute: number,
        meters: number | null,
        city: string | null = null
    ): DayPoint => ({
        at: `2024-03-01 ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00`,
        minute,
        lat: 45.76,
        lon: 4.835,
        meters,
        city,
    });
    const points = [point(480, 1_200, 'Lyon'), point(495, 800), point(510, null)];

    it('add the legs up, as far as each point and for the day', () => {
        expect(runningKm(points)).toEqual([0, 1.2, 2]);
        expect(dayKm(points)).toBe(2);
    });

    it('become ticks, read out in the file’s own spelling', () => {
        const marks = pointMarks(points);
        expect(marks.map((mark) => mark.start)).toEqual([480, 495, 510]);
        expect(marks[0].title).toBe('08:00');
        expect(marks[0].lines).toEqual([
            'geo:45.760000,4.835000',
            'Lyon',
            `${(0).toLocaleString()} km so far`,
        ]);
        expect(geoString({ lat: -1.5, lon: 2 })).toBe('geo:-1.500000,2.000000');
    });

    it('read kilometres at the scale they come in', () => {
        expect(formatKm(3.26)).toBe(`${(3.3).toLocaleString()} km`);
        expect(formatKm(38_981.2)).toBe(`${(38_981).toLocaleString()} km`);
    });
});

describe('fileOutline', () => {
    it('folds the file to one line per kind of entry, counted once there is an export', () => {
        const lines = fileOutline({ visits: 1_200, activities: 800, pathPoints: 40_000 });
        expect(lines[0].value).toBe('[');
        expect(lines[lines.length - 1].value).toBe(']');
        expect(lines.map((line) => line.note).filter(Boolean)).toEqual([
            `${(1_200).toLocaleString()} visits`,
            `${(800).toLocaleString()} activities`,
            `${(40_000).toLocaleString()} points, inside paths`,
            'And so on, in time order',
        ]);
        // Google's readings are faded here as everywhere in the guide.
        expect(lines.filter((line) => line.muted)).toHaveLength(2);
    });

    it('names the kinds without counting before any export', () => {
        expect(fileOutline(null)[1].note).toBe('Visits');
    });
});

describe('zoneTree', () => {
    it('hangs each town under its country, skipping the levels attribution left empty', () => {
        const tree = zoneTree([
            {
                country: 'France',
                region: 'Rhône',
                department: 'Métropole',
                city: 'Lyon',
                hours: 30,
            },
            {
                country: 'France',
                region: 'Rhône',
                department: null,
                city: 'Villeurbanne',
                hours: 10,
            },
            { country: 'Japan', region: null, department: null, city: 'Kyoto', hours: 5 },
            { country: 'Spain', region: 'Unknown', department: null, city: null, hours: 2 },
        ]);
        const names = (node: { name: string; children?: unknown[] }) =>
            (node.children as { name: string }[] | undefined)?.map((child) => child.name) ?? [];
        expect(names(tree)).toEqual(['France', 'Japan', 'Spain']);
        const japan = tree.children!.find((child) => child.name === 'Japan')!;
        expect(names(japan)).toEqual(['Kyoto']);
        expect(japan.children![0].filterKey).toBe('nearest_city');
        const spain = tree.children!.find((child) => child.name === 'Spain')!;
        expect(spain.children ?? []).toHaveLength(0);
    });
});

describe('formatHours', () => {
    it('reads hours at the scale they come in', () => {
        expect(formatHours(0.5)).toBe(`${(30).toLocaleString()} min`);
        expect(formatHours(6.54)).toBe(`${(6.5).toLocaleString()} h`);
        expect(formatHours(1240.4)).toBe(`${(1240).toLocaleString()} h`);
    });
});
