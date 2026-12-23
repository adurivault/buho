import { readPoint } from '#lib/data/sources/dawarich/points.ts';
import { describe, expect, it } from 'vitest';
import type { DayPoint } from '#lib/data/queries/positionsGuideQueries.ts';
import { parseTimelineData } from '#lib/data/sources/googleTimeline/parse.ts';
import {
    EXAMPLE_ENTRIES,
    dayKm,
    formatHours,
    geoString,
    pointMarks,
    runningKm,
    stepDay,
    timelineListing,
    zoneTree,
    arcItemListing,
    dawarichPointListing,
    garminRecordListing,
    longestOuting,
    semicircles,
    sportRows,
    trackCurves,
    trackMarks,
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
});

describe('zoneTree', () => {
    it('hangs each town under its country, skipping the levels attribution left empty', () => {
        const tree = zoneTree([
            {
                country: 'France',
                region: 'Rhône',
                department: 'Métropole',
                nearestCity: 'Lyon',
                hours: 30,
            },
            {
                country: 'France',
                region: 'Rhône',
                department: null,
                nearestCity: 'Villeurbanne',
                hours: 10,
            },
            { country: 'Japan', region: null, department: null, nearestCity: 'Kyoto', hours: 5 },
            { country: 'Spain', region: 'Unknown', department: null, nearestCity: null, hours: 2 },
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

describe('the guides of recorded tracks', () => {
    const outing = (sport: string | null, km: number, date = '2024-03-01') => ({
        start: `${date} 08:00:00`,
        end: `${date} 09:00:00`,
        date,
        sport,
        km,
        seconds: 3_600,
        points: 100,
        heart: null,
    });
    const point = (minute: number, extra: Record<string, unknown> = {}) => ({
        at: `2024-03-01 ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00`,
        minute,
        lat: 45,
        lon: 5,
        meters: 100,
        city: null,
        seconds: 60,
        kmh: 10,
        heart: 140,
        altitude: null,
        stationary: false,
        ...extra,
    });

    it('writes degrees in semicircles, 2³¹ to 180°', () => {
        expect(semicircles(180)).toBe(2 ** 31);
        expect(semicircles(-90)).toBe(-(2 ** 30));
        const lat = garminRecordListing().find((line) => line.value.includes('position_lat'))!;
        expect(lat.value).toContain(String(semicircles(48.8566)));
    });

    it('counts FIT’s time from the last day of 1989', () => {
        const stamp = garminRecordListing().find((line) => line.value.includes('timestamp'))!;
        const seconds = Number(stamp.value.trim().split(/\s+/).at(-1));
        expect(new Date((seconds + 631_065_600) * 1000).toISOString()).toBe(
            '2024-03-14T07:02:11.000Z'
        );
    });

    it('prints an Arc trip as valid JSON', () => {
        const text = arcItemListing()
            .map(
                (line) =>
                    `${line.key === undefined ? '' : `"${line.key}": `}${line.value}${line.comma ? ',' : ''}`
            )
            .join('\n');
        expect(JSON.parse(text).samples[0].location.horizontalAccuracy).toBe(8);
    });

    it('adds up the outings by sport, most ground first', () => {
        const rows = sportRows([
            outing('running', 10),
            outing('cycling', 30),
            outing('running', 5),
        ]);
        expect(rows.map((row) => [row.label, row.figure, row.detail])).toEqual([
            ['Cycling', '30 km', '1 outing'],
            ['Running', '15 km', '2 outings'],
        ]);
        expect(rows[1].share).toBe(0.5);
        expect(longestOuting([outing('running', 10), outing('cycling', 30)])?.sport).toBe(
            'cycling'
        );
    });

    it('draws the curves a source recorded, and only those', () => {
        const curves = trackCurves([point(480), point(481, { heart: 150 })]);
        expect(curves.map((curve) => curve.id)).toEqual(['speed', 'heart']);
    });

    it('spans a visit across its stay, a fix as a tick', () => {
        const marks = trackMarks([point(480, { stationary: true, seconds: 3_900 }), point(546)]);
        expect(marks[0]).toMatchObject({ start: 480, end: 545 });
        expect(marks[0].lines?.[0]).toBe('A visit, 1 h 05');
        expect(marks[1].end).toBeUndefined();
    });
});

describe('dawarichPointListing', () => {
    it('is a point the parser keeps', () => {
        const text = dawarichPointListing
            .map(
                (line) =>
                    `${line.key === undefined ? '' : `"${line.key}": `}${line.value}${line.comma ? ',' : ''}`
            )
            .join('');
        expect(readPoint(JSON.parse(text))).toMatchObject({
            lat: 48.8566,
            lon: 2.3522,
            speed: 1.4,
        });
    });
});
