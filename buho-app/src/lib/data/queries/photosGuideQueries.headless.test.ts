// @vitest-environment node
//
// The photos guide's reads, against the real engine, over an invented library:
// no real picture, place or person.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhotoFace, PhotoRow } from '#lib/types/photos.ts';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from '../db/headless.testutil';
import { PHOTO_FACES_TABLE, PHOTOS_TABLE } from '../db/photos';
import { stageAndMerge } from '../db/staging';
import {
    getBursts,
    getCamerasByMonth,
    getDayPhotos,
    getOpened,
    getOriginsByMonth,
    getPhotoDays,
    getPhotoGuideSummary,
    getScoreSample,
    getScoresPresent,
    getStoredPhotoRow,
} from './photosGuideQueries';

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

const sink = () => ({
    query: (sql: string) => conn.query(sql),
    registerFileText: (name: string, text: string) => db.registerFileText(name, text),
});

const store = (rows: PhotoRow[]) => stageAndMerge(sink(), PHOTOS_TABLE, rows);

const storeFaces = (faces: PhotoFace[]) => {
    conn.query(`CREATE TABLE IF NOT EXISTS photo_faces (${PHOTO_FACES_TABLE.schema})`);
    return stageAndMerge(sink(), PHOTO_FACES_TABLE, faces);
};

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
        selfie: false,
        portrait: false,
        burst: false,
        burstFrames: null,
        orientation: 1,
        edited: false,
        durationSeconds: null,
        cameraMake: null,
        cameraModel: null,
        lens: null,
        importedByApp: null,
        importedByName: null,
        importedBy: null,
        views: null,
        plays: null,
        shares: null,
        faces: 0,
        people: [],
        scores: {},
        ...extra,
    };
}

beforeEach(async () => {
    conn.query('DROP TABLE IF EXISTS photos');
    conn.query(`CREATE TABLE photos (${PHOTOS_TABLE.schema})`);
    conn.query('DROP TABLE IF EXISTS photo_faces');
    await store([
        photo('A', '2024-01-05 08:15:30', {
            importedByApp: 'com.apple.camera',
            cameraMake: 'Apple',
            cameraModel: 'Phone One',
            views: 12,
            faces: 2,
            scores: { overall: 0.8, failure: -0.5 },
        }),
        photo('B', '2024-01-05 19:45:00', {
            kind: 'video',
            durationSeconds: 30,
            importedByApp: 'com.apple.camera',
            cameraModel: 'Phone One',
            views: 0,
        }),
        photo('C', '2024-01-05 12:00:00', {
            subtype: 'screenshot',
            importedByApp: 'com.apple.springboard',
            views: 3,
        }),
        photo('D', '2024-03-02 10:00:00', {
            burst: true,
            burstFrames: 7,
            importedByName: 'Some App',
            cameraModel: 'Phone Two',
            scores: { overall: 0.3 },
        }),
        photo('E', '2025-06-01 09:00:00', {
            utcOffsetMinutes: null,
            lat: 12.5,
            lon: -3.25,
            importedBy: 1,
            cameraModel: '  ',
            scores: { overall: 0.5, pleasant_composition: 0.1 },
        }),
    ]);
});

describe('the library as a whole', () => {
    it('counts photos, videos, days and the pictures naming no camera', async () => {
        expect(await getPhotoGuideSummary()).toEqual({
            photos: 4,
            videos: 1,
            faces: 0, // no faces table yet
            days: 3,
            firstDate: '2024-01-05',
            lastDate: '2025-06-01',
            scored: 3,
            withoutCamera: 2,
        });
    });

    it('counts the faces once the library has some', async () => {
        await storeFaces([
            {
                source: 'apple-photos',
                uuid: 'F1',
                asset: 'A',
                personKey: null,
                person: null,
                keyFace: false,
                centerX: 0.5,
                centerY: 0.5,
                size: 0.1,
                attributes: {},
            },
        ]);
        expect((await getPhotoGuideSummary()).faces).toBe(2);
    });
});

describe('one day, one photo', () => {
    it('lists every day with its count and how long it lasted', async () => {
        expect(await getPhotoDays()).toEqual([
            { date: '2024-01-05', items: 3, spanMinutes: 689.5 },
            { date: '2024-03-02', items: 1, spanMinutes: 0 },
            { date: '2025-06-01', items: 1, spanMinutes: 0 },
        ]);
    });

    it('gives a day its pictures in order, on the clock they were taken by', async () => {
        const day = await getDayPhotos('2024-01-05');
        expect(day.map((photo) => photo.uuid)).toEqual(['A', 'C', 'B']);
        expect(day[0]).toMatchObject({ time: '08:15:30', kind: 'photo', origin: 'Camera' });
        expect(day[0].minute).toBeCloseTo(495.5);
        expect(day[1]).toMatchObject({ subtype: 'screenshot', origin: 'Screenshot' });
        expect(day[2]).toMatchObject({ kind: 'video', durationSeconds: 30 });
        expect(await getDayPhotos('2024-02-01')).toEqual([]);
    });

    it('reads back one photo as it was stored', async () => {
        const row = await getStoredPhotoRow('E');
        expect(row).toMatchObject({
            uuid: 'E',
            timestamp: '2025-06-01 09:00:00',
            utcOffsetMinutes: null,
            kind: 'photo',
            lat: 12.5,
            lon: -3.25,
            burst: false,
            scores: { overall: 0.5, pleasant_composition: 0.1 },
        });
        expect((await getStoredPhotoRow('D'))?.burstFrames).toBe(7);
        expect(await getStoredPhotoRow('nope')).toBeNull();
    });
});

describe('zooming out', () => {
    it('counts the pictures each app added, month by month', async () => {
        expect(await getOriginsByMonth()).toEqual([
            { month: '2024-01', origin: 'Camera', items: 2 },
            { month: '2024-01', origin: 'Screenshot', items: 1 },
            { month: '2024-03', origin: 'Some App', items: 1 },
            // Older than the app's name: Photos' code 1 is the Camera.
            { month: '2025-06', origin: 'Camera', items: 1 },
        ]);
    });

    it('counts the pictures each camera took, leaving out the blank ones', async () => {
        expect(await getCamerasByMonth()).toEqual([
            { camera: 'Phone One', month: '2024-01', items: 2 },
            { camera: 'Phone Two', month: '2024-03', items: 1 },
        ]);
    });

    it('lists the bursts with the frames each shot', async () => {
        expect(await getBursts()).toEqual([
            { uuid: 'D', date: '2024-03-02', time: '10:00', frames: 7 },
        ]);
    });

    it('counts opens: never, in all, and the most opened first', async () => {
        const opened = await getOpened(2);
        expect(opened).toMatchObject({ counted: 3, never: 1, opens: 15 });
        expect(opened.top).toEqual([
            { uuid: 'A', date: '2024-01-05', kind: 'photo', views: 12 },
            { uuid: 'C', date: '2024-01-05', kind: 'photo', views: 3 },
        ]);
    });
});

describe('the scores', () => {
    it('says which scores the library carries', async () => {
        expect(await getScoresPresent(['overall', 'curation', 'failure'])).toEqual([
            'overall',
            'failure',
        ]);
        expect(await getScoresPresent([])).toEqual([]);
    });

    it('samples photos with an overall score, screenshots left out, spread through time', async () => {
        const all = await getScoreSample(['overall', 'pleasant_composition'], 10);
        expect(all.map((photo) => photo.uuid)).toEqual(['A', 'D', 'E']);
        expect(all[2]).toEqual({
            uuid: 'E',
            date: '2025-06-01',
            year: 2025,
            scores: { overall: 0.5, pleasant_composition: 0.1 },
        });
        // Two out of three: the first photo of each half of the library.
        const two = await getScoreSample(['overall'], 2);
        expect(two.map((photo) => photo.uuid)).toEqual(['A', 'E']);
    });

    it('spreads a large sample evenly', async () => {
        conn.query('DELETE FROM photos');
        await store(
            Array.from({ length: 40 }, (_, i) =>
                photo(
                    `P${String(i).padStart(2, '0')}`,
                    `2024-02-${String((i % 28) + 1).padStart(2, '0')} ${String(Math.floor(i / 28) + 8).padStart(2, '0')}:00:00`,
                    {
                        scores: { overall: i / 40 },
                    }
                )
            )
        );
        const sample = await getScoreSample(['overall'], 10);
        expect(sample).toHaveLength(10);
        expect(new Set(sample.map((photo) => photo.uuid)).size).toBe(10);
    });
});
