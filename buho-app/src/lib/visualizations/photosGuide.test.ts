import { describe, expect, it } from 'vitest';
import type { DayPhoto, StoredPhotoRow } from '#lib/data/queries/photosGuideQueries.ts';
import {
    CORE_DATA_EPOCH,
    EXAMPLE_PHOTO,
    LIBRARY_LINES,
    assetListing,
    cameraLanes,
    coreDataSeconds,
    dayOfLeapYear,
    monthsBetween,
    offsetLabel,
    originSeries,
    percent,
    photoMarks,
    pickPhotoDay,
    rankBy,
    sqlScalar,
    utcMoment,
} from './photosGuide';

// Every row here is invented: no real library, place or person.

const valueOf = (lines: ReturnType<typeof assetListing>, key: string) =>
    lines.find((line) => line.key === key);

describe('Core Data dates', () => {
    it('counts seconds from 1 January 2001, UTC', () => {
        expect(coreDataSeconds('2001-01-01 00:00:00', 0)).toBe(0);
        // An hour ahead of UTC: one in the morning there is midnight in UTC.
        expect(coreDataSeconds('2001-01-01 01:00:00', 60)).toBe(0);
        expect(coreDataSeconds('2023-07-14 18:42:07', 120)).toBe(
            Date.UTC(2023, 6, 14, 16, 42, 7) / 1000 - CORE_DATA_EPOCH
        );
    });

    it('reads a time with no offset as UTC', () => {
        expect(coreDataSeconds('2001-01-02 00:00:00', null)).toBe(86_400);
    });

    it('words an instant the same in every locale', () => {
        expect(utcMoment(Date.UTC(2023, 6, 14, 16, 42, 7))).toBe('2023-07-14 16:42 UTC');
        expect(offsetLabel(120)).toBe('+02:00');
        expect(offsetLabel(-330)).toBe('−05:30');
        expect(offsetLabel(0)).toBe('+00:00');
    });
});

describe('sqlScalar', () => {
    it('prints values as sqlite3 does', () => {
        expect(sqlScalar(null)).toEqual({ value: 'NULL', tone: 'null' });
        expect(sqlScalar(true)).toEqual({ value: '1', tone: 'number' });
        expect(sqlScalar(4032)).toEqual({ value: '4032', tone: 'number' });
        expect(sqlScalar("it's")).toEqual({ value: "'it''s'", tone: 'string' });
    });
});

describe('assetListing', () => {
    const lines = assetListing(EXAMPLE_PHOTO);

    it('puts the photo back into the columns of ZASSET and the tables beside it', () => {
        const tables = lines.filter((line) => line.key === undefined && !line.muted);
        expect(tables.map((line) => line.value)).toEqual([
            'ZASSET',
            'ZADDITIONALASSETATTRIBUTES',
            'ZEXTENDEDATTRIBUTES',
            'ZCOMPUTEDASSETATTRIBUTES',
        ]);
        expect(valueOf(lines, 'ZUUID')?.value).toBe(`'${EXAMPLE_PHOTO.uuid}'`);
        expect(valueOf(lines, 'ZDATECREATED')?.value).toBe(
            String(coreDataSeconds(EXAMPLE_PHOTO.timestamp, 120))
        );
        expect(valueOf(lines, 'ZDATECREATED')?.note).toContain('2023-07-14 16:42 UTC');
        expect(valueOf(lines, 'ZTIMEZONEOFFSET')?.value).toBe('7200');
        expect(valueOf(lines, 'ZTIMEZONEOFFSET')?.note).toBe('+02:00: 18:42 there');
        // A Live Photo.
        expect(valueOf(lines, 'ZKINDSUBTYPE')?.value).toBe('2');
        expect(valueOf(lines, 'ZKIND')?.value).toBe('0');
    });

    it('writes −180 where no place was recorded, as Photos does', () => {
        expect(valueOf(lines, 'ZLATITUDE')?.value).toBe('-180');
        expect(valueOf(lines, 'ZLONGITUDE')?.value).toBe('-180');
        expect(valueOf(lines, 'ZREVERSELOCATIONDATA')?.value).toBe('NULL');
    });

    it('prints a located photo with its coordinates and its place-name blob', () => {
        const located = assetListing({ ...EXAMPLE_PHOTO, lat: 10.5, lon: -20.25 });
        expect(valueOf(located, 'ZLATITUDE')?.value).toBe('10.5');
        expect(valueOf(located, 'ZLONGITUDE')?.value).toBe('-20.25');
        expect(valueOf(located, 'ZREVERSELOCATIONDATA')?.value).toMatch(/^x'62706c69/);
    });

    it('cuts long text short, but never a uuid', () => {
        const long: StoredPhotoRow = {
            ...EXAMPLE_PHOTO,
            lens: 'An invented lens with a name far too long to print whole',
        };
        const lens = valueOf(assetListing(long), 'ZLENSMODEL')!.value;
        expect(lens.endsWith("…'")).toBe(true);
        expect(lens.length).toBeLessThanOrEqual(38);
        expect(valueOf(assetListing(long), 'ZUUID')!.value).not.toContain('…');
    });

    it('notes a burst and a video by what Buho kept of them', () => {
        const burst = assetListing({ ...EXAMPLE_PHOTO, burst: true, burstFrames: 9 });
        expect(valueOf(burst, 'ZAVALANCHEUUID')?.note).toContain('9 frames');
        const video = assetListing({
            ...EXAMPLE_PHOTO,
            kind: 'video',
            subtype: null,
            durationSeconds: 12.5,
        });
        expect(valueOf(video, 'ZKIND')?.value).toBe('1');
        expect(valueOf(video, 'ZDURATION')?.value).toBe('12.5');
        expect(valueOf(video, 'ZKINDSUBTYPE')?.value).toBe('0');
    });

    it('marks what Buho does not read in the library', () => {
        const notRead = LIBRARY_LINES.filter((line) => line.muted).map((line) => line.value);
        expect(notRead).toEqual(['search/', 'journals/', 'originals/', 'private/', 'scopes/']);
        expect(LIBRARY_LINES.some((line) => line.value === 'Photos.sqlite-wal')).toBe(true);
    });
});

describe('pickPhotoDay', () => {
    const day = (date: string, items: number, spanMinutes: number) => ({
        date,
        items,
        spanMinutes,
    });

    it('opens on a day with many pictures spread over many hours', () => {
        const days = [
            day('2021-01-01', 8, 1430), // a whole day, few pictures
            day('2021-01-02', 40, 20), // many pictures in a few minutes
            day('2021-01-03', 30, 600), // many, through the day
            day('2021-01-04', 2, 300),
        ];
        expect(pickPhotoDay(days)).toBe('2021-01-03');
    });

    it('leaves out the busiest one per cent of days', () => {
        const days = Array.from({ length: 200 }, (_, i) =>
            day(
                `2020-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
                5,
                300
            )
        );
        days[10] = { ...days[10], items: 20, spanMinutes: 600 };
        days[199] = { ...days[199], items: 900, spanMinutes: 840 };
        days[198] = { ...days[198], items: 800, spanMinutes: 840 };
        expect(pickPhotoDay(days)).toBe(days[10].date);
    });

    it('caps the spread at fourteen hours, and breaks a tie on the latest day', () => {
        expect(pickPhotoDay([day('2021-01-01', 10, 900), day('2021-01-02', 10, 1000)])).toBe(
            '2021-01-02'
        );
        expect(pickPhotoDay([])).toBeNull();
    });
});

describe('photoMarks', () => {
    const photo = (extra: Partial<DayPhoto>): DayPhoto => ({
        uuid: 'U',
        time: '09:30:00',
        minute: 570,
        kind: 'photo',
        subtype: null,
        durationSeconds: null,
        burstFrames: null,
        origin: 'Camera',
        filename: 'IMG_0001.HEIC',
        ...extra,
    });

    it('draws a photo as a tick, a video as long as it lasted, a screenshot faint', () => {
        const [still, video, screen] = photoMarks([
            photo({}),
            photo({ kind: 'video', durationSeconds: 120, minute: 600, time: '10:00:00' }),
            photo({ subtype: 'screenshot', origin: 'Screenshot', time: '11:00:00', minute: 660 }),
        ]);
        expect(still).toMatchObject({ start: 570, end: undefined, title: '09:30 · Photo' });
        expect(still.lines).toEqual(['Added by Camera', 'IMG_0001.HEIC']);
        expect(video).toMatchObject({ start: 600, end: 602, title: '10:00 · Video' });
        expect(screen.faint).toBe(true);
        // The origin is not repeated when it is the kind of shot.
        expect(screen.lines).toEqual(['IMG_0001.HEIC']);
    });
});

describe('monthsBetween', () => {
    it('lists every month, both ends included, across a new year', () => {
        expect(monthsBetween('2022-11', '2023-02')).toEqual([
            '2022-11',
            '2022-12',
            '2023-01',
            '2023-02',
        ]);
        expect(monthsBetween('2023-02', '2023-01')).toEqual([]);
    });
});

describe('originSeries', () => {
    it('keeps the apps that added the most and folds the rest into Other', () => {
        const series = originSeries(
            [
                { month: '2023-01', origin: 'Camera', items: 10 },
                { month: '2023-01', origin: 'Safari', items: 1 },
                { month: '2023-03', origin: 'Camera', items: 4 },
                { month: '2023-03', origin: 'Screenshot', items: 6 },
                { month: '2023-03', origin: 'Mail', items: 2 },
            ],
            2
        );
        expect(series.keys).toEqual(['Camera', 'Screenshot', 'Other']);
        expect(series.totals).toEqual([
            { origin: 'Camera', items: 14 },
            { origin: 'Screenshot', items: 6 },
            { origin: 'Other', items: 3 },
        ]);
        // February had nothing and is there with zeros.
        expect(series.months).toEqual(['2023-01', '2023-02', '2023-03']);
        expect(series.rows[1]).toEqual({ month: '2023-02', Camera: 0, Screenshot: 0, Other: 0 });
        expect(series.rows[2]).toEqual({ month: '2023-03', Camera: 4, Screenshot: 6, Other: 2 });
    });

    it('folds nothing when one app too many would be all of Other', () => {
        const series = originSeries(
            [
                { month: '2023-01', origin: 'Camera', items: 3 },
                { month: '2023-01', origin: 'Mail', items: 1 },
            ],
            1
        );
        expect(series.keys).toEqual(['Camera', 'Mail']);
    });
});

describe('cameraLanes', () => {
    it('keeps the cameras with the most pictures, in the order they first appear', () => {
        const lanes = cameraLanes(
            [
                { camera: 'Phone B', month: '2021-05', items: 50 },
                { camera: 'Phone A', month: '2019-02', items: 30 },
                { camera: 'Phone A', month: '2020-01', items: 5 },
                { camera: 'Scanner', month: '2018-01', items: 1 },
            ],
            2
        );
        expect(lanes.map((lane) => lane.camera)).toEqual(['Phone A', 'Phone B']);
        expect(lanes[0]).toMatchObject({ items: 35, first: '2019-02', last: '2020-01' });
        expect(lanes[0].months.get('2020-01')).toBe(5);
    });
});

describe('rankBy', () => {
    it('ranks the highest score first and puts the unscored last, in time order', () => {
        const sample = [
            { uuid: 'a', date: '2020-01-01', year: 2020, scores: { overall: 0.2 } },
            { uuid: 'b', date: '2021-01-01', year: 2021, scores: {} },
            { uuid: 'c', date: '2022-01-01', year: 2022, scores: { overall: 0.9 } },
            { uuid: 'd', date: '2019-01-01', year: 2019, scores: {} },
        ];
        expect(rankBy(sample, 'overall').map((photo) => photo.uuid)).toEqual(['c', 'a', 'b', 'd']);
        // The sample itself is left as it was.
        expect(sample[0].uuid).toBe('a');
    });
});

describe('dayOfLeapYear', () => {
    it('gives every date the same place whatever the year', () => {
        expect(dayOfLeapYear('2023-01-01')).toBe(0);
        expect(dayOfLeapYear('2024-02-29')).toBe(59);
        expect(dayOfLeapYear('2023-03-01')).toBe(60);
        expect(dayOfLeapYear('2024-03-01')).toBe(60);
        expect(dayOfLeapYear('2023-12-31')).toBe(365);
    });
});

describe('percent', () => {
    it('rounds a share and never shows a small one as nothing', () => {
        expect(percent(0.391)).toBe(`${(39).toLocaleString()}%`);
        expect(percent(0.001)).toBe('<1%');
        expect(percent(0)).toBe('0%');
    });
});
