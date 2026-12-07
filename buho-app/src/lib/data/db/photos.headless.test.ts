// @vitest-environment node
//
// The photos table and every read of it, against the real engine: staging
// with its dedupe on (source, uuid), the people list as a VARCHAR[], and the
// explorer's and the calendar's queries over what was stored.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhotoRow } from '#lib/types/photos.ts';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from './headless.testutil';
import { PHOTOS_TABLE } from './photos';
import { stageAndMerge } from './staging';
import {
    getPhotosByHourWeekday,
    getPhotosPerMonth,
    getPhotosSummary,
    getScoreAvailability,
    getScoreByMonth,
    getTopPeople,
} from '../queries/photosQueries';
import { getDayTimeline, getYearData, type LoadedModules } from '../queries/calendarQueries';

const runQuery = vi.hoisted(() => vi.fn());
vi.mock('#lib/data/db/index.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('#lib/data/db/index.ts')>()),
    query: runQuery,
}));
vi.mock('../db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../db')>()),
    query: runQuery,
}));

let db: HeadlessDuckDB;
let conn: HeadlessConnection;

beforeAll(async () => {
    ({ db, conn } = await openHeadlessDuckDB());
    runQuery.mockImplementation(headlessQuery(conn));
});

afterAll(() => {
    conn?.close();
    db?.terminate?.();
});

beforeEach(() => {
    conn.query('DROP TABLE IF EXISTS photos');
    conn.query(`CREATE TABLE photos (${PHOTOS_TABLE.schema})`);
});

const store = (rows: PhotoRow[]) =>
    stageAndMerge(
        {
            query: (sql) => conn.query(sql),
            registerFileText: (name, text) => db.registerFileText(name, text),
        },
        PHOTOS_TABLE,
        rows
    );

function photo(uuid: string, timestamp: string, extra: Partial<PhotoRow> = {}): PhotoRow {
    return {
        source: 'apple-photos',
        uuid,
        timestamp,
        date: timestamp.slice(0, 10),
        utcOffsetMinutes: 60,
        kind: 'photo',
        subtype: null,
        filename: `${uuid}.HEIC`,
        width: 4032,
        height: 3024,
        lat: null,
        lon: null,
        favorite: false,
        hidden: false,
        selfie: false,
        portrait: false,
        burst: false,
        faces: 0,
        people: [],
        scores: {},
        ...extra,
    };
}

const count = () => Number(conn.query('SELECT COUNT(*) AS n FROM photos').toArray()[0].toJSON().n);

describe('storing photos', () => {
    it('stores a batch where nobody is named yet', async () => {
        await store([photo('A', '2024-01-05 10:00:00'), photo('B', '2024-01-05 11:00:00')]);
        expect(count()).toBe(2);
        // A batch of empty lists gives JSON nothing to infer a type from.
        const [row] = conn
            .query(`SELECT CAST(len(people) AS INTEGER) AS n, typeof(people) AS t FROM photos`)
            .toArray();
        expect(row.toJSON()).toEqual({ n: 0, t: 'VARCHAR[]' });
    });

    it('keeps each photo once, across drops and within one', async () => {
        await store([photo('A', '2024-01-05 10:00:00'), photo('A', '2024-01-05 10:00:00')]);
        await store([photo('A', '2024-01-05 10:00:00'), photo('B', '2024-01-06 10:00:00')]);
        expect(count()).toBe(2);
    });
});

describe('the explorer’s reads', () => {
    beforeEach(async () => {
        await store([
            photo('A', '2024-01-05 10:15:00', {
                people: ['Alex Example', 'Sam'],
                faces: 2,
                lat: 10.5,
                lon: -30.25,
                favorite: true,
                scores: { overall: 0.2 },
            }),
            photo('B', '2024-01-20 10:45:00', {
                people: ['Alex Example'],
                faces: 1,
                scores: { overall: 0.6 },
            }),
            // A month with nothing between them.
            photo('C', '2024-03-02 22:00:00', { kind: 'video' }),
            photo('D', '2024-03-03 09:00:00', { subtype: 'screenshot', selfie: true }),
        ]);
    });

    it('sums the library up', async () => {
        expect(await getPhotosSummary()).toEqual({
            total: 4,
            videos: 1,
            firstDay: '2024-01-05',
            lastDay: '2024-03-03',
            located: 1,
            favorites: 1,
            withPeople: 2,
            screenshots: 1,
            selfies: 1,
        });
    });

    it('counts every month, the empty ones included', async () => {
        expect(await getPhotosPerMonth()).toEqual([
            { month: '2024-01', photos: 2, videos: 0 },
            { month: '2024-02', photos: 0, videos: 0 },
            { month: '2024-03', photos: 1, videos: 1 },
        ]);
    });

    it('places photos in the week by their own clock', async () => {
        const cells = await getPhotosByHourWeekday();
        // 2024-01-05 was a Friday.
        expect(cells).toContainEqual({ weekday: 4, hour: 10, count: 1 });
        expect(cells.reduce((sum, cell) => sum + cell.count, 0)).toBe(4);
    });

    it('ranks the people named', async () => {
        expect(await getTopPeople()).toEqual([
            { name: 'Alex Example', photos: 2, firstDay: '2024-01-05', lastDay: '2024-01-20' },
            { name: 'Sam', photos: 1, firstDay: '2024-01-05', lastDay: '2024-01-05' },
        ]);
    });

    it('offers only the scores the library carries, month by month', async () => {
        expect(await getScoreAvailability()).toEqual([
            { id: 'overall', label: 'Overall', scored: 2 },
        ]);
        const [january] = await getScoreByMonth('overall');
        expect(january).toMatchObject({ month: '2024-01', scored: 2 });
        expect(january.median).toBeCloseTo(0.4);
    });

    it('refuses a score it does not know', async () => {
        await expect(getScoreByMonth('drop table' as never)).rejects.toThrow(/Unknown score/);
    });
});

describe('the calendar’s reads', () => {
    const loaded: LoadedModules = {
        listening: false,
        positions: false,
        messages: false,
        activity: false,
        steps: false,
        health: false,
        photos: true,
    };

    beforeEach(async () => {
        await store([
            photo('A', '2024-01-05 10:15:00'),
            photo('B', '2024-01-05 18:30:00', { kind: 'video' }),
            photo('C', '2024-01-06 09:00:00', { subtype: 'screenshot' }),
        ]);
    });

    it('counts the photos of each day of the year', async () => {
        const data = await getYearData(2024, loaded);
        expect(data.photos).toEqual([
            { date: '2024-01-05', value: 2 },
            { date: '2024-01-06', value: 1 },
        ]);
    });

    it('puts each photo of the day at its minute', async () => {
        const day = await getDayTimeline('2024-01-05', loaded);
        expect(day.photos).toEqual([
            { minute: 615, kind: 'photo', subtype: null, filename: 'A.HEIC' },
            { minute: 1110, kind: 'video', subtype: null, filename: 'B.HEIC' },
        ]);
    });
});
