// @vitest-environment node
//
// The photos table and every read of it, against the real engine: staging
// with its dedupe on (source, uuid), the people list as a VARCHAR[], and the
// explorer's and the calendar's queries over what was stored.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhotoFace, PhotoRow } from '#lib/types/photos.ts';
import {
    headlessQuery,
    openHeadlessDuckDB,
    type HeadlessConnection,
    type HeadlessDuckDB,
} from './headless.testutil';
import { PHOTO_FACES_TABLE, PHOTOS_TABLE } from './photos';
import { stageAndMerge } from './staging';
import {
    getFaceCount,
    getFaceGuesses,
    getFlipFaces,
    getFrames,
    getGuessedAttributes,
    getPeopleTraits,
    getPrintedFaces,
    getGuessesOverTime,
    getLibraryFacts,
    getPeople,
    getPhotoBasePoints,
    getPhotoDetail,
    getPhotoTimeDomain,
    getScoreCounts,
    getScoreField,
    getSeenOnceCount,
    floats,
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
    conn.query('DROP TABLE IF EXISTS photo_faces');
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

const storeFaces = (faces: PhotoFace[]) => {
    conn.query(`CREATE TABLE IF NOT EXISTS photo_faces (${PHOTO_FACES_TABLE.schema})`);
    return stageAndMerge(
        {
            query: (sql) => conn.query(sql),
            registerFileText: (name, text) => db.registerFileText(name, text),
        },
        PHOTO_FACES_TABLE,
        faces
    );
};

function face(uuid: string, asset: string, extra: Partial<PhotoFace> = {}): PhotoFace {
    return {
        source: 'apple-photos',
        uuid,
        asset,
        personKey: null,
        person: null,
        keyFace: false,
        centerX: 0.5,
        centerY: 0.5,
        size: 0.1,
        roll: null,
        yaw: null,
        quality: null,
        blur: null,
        print: null,
        attributes: {},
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
                favorite: true,
                cameraModel: 'iPhone 99',
                importedByName: 'Camera',
                scores: { overall: 0.2 },
            }),
            photo('B', '2024-01-20 10:45:00', { people: ['Alex Example'], faces: 1 }),
            photo('C', '2024-03-02 22:30:00', { kind: 'video' }),
            photo('D', '2024-03-03 09:00:00', { subtype: 'screenshot' }),
        ]);
    });

    it('gives each photo a day, an hour and the values the pies split it by', async () => {
        const points = await getPhotoBasePoints();
        expect(points.map((p) => p.uuid)).toEqual(['A', 'B', 'C', 'D']);
        expect(points[0]).toMatchObject({
            x: Date.UTC(2024, 0, 5),
            y: 10.25,
            fKind: 'Photo',
            fOrigin: 'Camera',
            fCamera: 'iPhone 99',
            // 2024-01-05 was a Friday.
            dow: '5',
            year: '2024',
            people: ['Alex Example', 'Sam'],
        });
        // Every score, in order, NaN where Photos gave none.
        expect(points[0].scores[0]).toBe(0.2);
        expect(Number.isNaN(points[0].scores[1])).toBe(true);
        expect(points[2]).toMatchObject({ fKind: 'Video', fOrigin: 'Unknown', people: [] });
        expect(points[3].fKind).toBe('Screenshot');
        expect(await getPhotoTimeDomain()).toEqual([Date.UTC(2024, 0, 5), Date.UTC(2024, 2, 3)]);
    });

    it('lists the people, named or met often enough, with Photos’ own face for each', async () => {
        expect(await getPeople()).toEqual([]);
        await storeFaces([
            face('F1', 'A', { personKey: 'P-ALEX', person: 'Alex Example', size: 0.2 }),
            face('F2', 'B', { personKey: 'P-ALEX', person: 'Alex Example', keyFace: true }),
            face('F3', 'A', { personKey: 'P-SAM', person: 'Sam', size: 0.3 }),
            // Grouped, never named: not listed.
            face('F4', 'B', { personKey: 'P-NONAME' }),
        ]);
        expect(await getPeople()).toEqual([
            {
                personKey: 'P-ALEX',
                name: 'Alex Example',
                faces: 2,
                face: { asset: 'B', centerX: 0.5, centerY: 0.5, size: 0.1 },
            },
            {
                personKey: 'P-SAM',
                name: 'Sam',
                faces: 1,
                face: { asset: 'A', centerX: 0.5, centerY: 0.5, size: 0.3 },
            },
        ]);
        // Nobody named this one, and Photos saw them once: listed only below
        // a lower bar.
        expect((await getPeople(1)).map((p) => [p.personKey, p.name, p.faces])).toEqual([
            ['P-ALEX', 'Alex Example', 2],
            ['P-NONAME', null, 1],
            ['P-SAM', 'Sam', 1],
        ]);
        // Each photo knows whose faces it holds, named or not.
        const points = await getPhotoBasePoints();
        expect(points.find((p) => p.uuid === 'A')?.personKeys.sort()).toEqual(['P-ALEX', 'P-SAM']);
        expect(points.find((p) => p.uuid === 'B')?.personKeys.sort()).toEqual([
            'P-ALEX',
            'P-NONAME',
        ]);
        expect(points.find((p) => p.uuid === 'C')?.personKeys).toEqual([]);
    });
});

describe('the scores page’s reads', () => {
    beforeEach(async () => {
        await store([
            photo('LOW', '2024-01-01 10:00:00', { scores: { overall: 0.1, noise: -0.5 } }),
            photo('MID', '2024-01-02 10:00:00', { scores: { overall: 0.5, noise: -0.1 } }),
            photo('HIGH', '2024-01-03 10:00:00', { scores: { overall: 0.9 } }),
            photo('NONE', '2024-01-04 10:00:00'),
        ]);
    });

    it('counts the pictures each score was computed for, and leaves out the rest', async () => {
        expect(await getScoreCounts()).toEqual({ overall: 3, noise: 2 });
    });

    it('gives the field every picture that has both scores', async () => {
        expect(await getScoreField('overall', 'noise')).toEqual([
            { uuid: 'LOW', taken: '2024-01-01 10:00:00', x: 0.1, y: -0.5 },
            { uuid: 'MID', taken: '2024-01-02 10:00:00', x: 0.5, y: -0.1 },
        ]);
    });

    it('says where a picture stands on each score it has', async () => {
        const detail = await getPhotoDetail('MID');
        expect(detail).toMatchObject({ uuid: 'MID', kind: 'Photo', origin: 'Unknown' });
        expect(detail!.scores).toEqual({ overall: 0.5, noise: -0.1 });
        // One of three scored below it on overall, one of two on noise.
        expect(detail!.below.overall).toBeCloseTo(1 / 3);
        expect(detail!.below.noise).toBeCloseTo(1 / 2);
        expect(await getPhotoDetail('NOT-THERE')).toBeNull();
    });

    it('refuses a score it does not know', async () => {
        await expect(getScoreField('drop table' as never, 'overall')).rejects.toThrow(
            /Unknown score/
        );
    });
});

describe('the guide’s reads', () => {
    beforeEach(async () => {
        await store([
            photo('A', '2019-05-01 10:00:00', { cameraModel: 'iPhone 7', favorite: true }),
            photo('B', '2019-06-01 10:00:00', {
                cameraModel: 'iPhone 7',
                burst: true,
                burstFrames: 9,
            }),
            photo('C', '2022-02-01 10:00:00', {
                cameraModel: 'iPhone 99',
                importedByName: 'Camera',
            }),
            photo('D', '2022-02-02 10:00:00', {
                subtype: 'screenshot',
                importedByName: 'Screenshot',
                edited: true,
            }),
        ]);
        await storeFaces([
            face('F1', 'A', {
                personKey: 'P-ALEX',
                person: 'Alex Example',
                attributes: { age: 3, gender: 1 },
            }),
            face('F2', 'C', {
                personKey: 'P-ALEX',
                person: 'Alex Example',
                attributes: { age: 4, gender: 1 },
            }),
            face('F3', 'B', {
                personKey: 'P-ALEX',
                person: 'Alex Example',
                attributes: { age: 4, gender: 2 },
            }),
            face('F4', 'C', { personKey: 'P-SAM', person: 'Sam', attributes: { gender: 2 } }),
        ]);
    });

    it('sums the library up', async () => {
        expect(await getLibraryFacts()).toMatchObject({
            photos: 4,
            videos: 0,
            screenshots: 1,
            favorites: 1,
            edited: 1,
            bursts: 1,
            burstFrames: 9,
            firstDay: '2019-05-01',
            lastDay: '2022-02-02',
            withViews: 0,
        });
    });

    it('names who added each picture, from the app, the shot or Photos’ code', async () => {
        conn.query('DELETE FROM photos');
        await store([
            photo('APP', '2024-01-01 10:00:00', {
                importedByApp: 'com.apple.springboard',
                importedByName: 'SpringBoard',
            }),
            photo('NAMED', '2024-01-02 10:00:00', {
                importedByApp: 'com.example.notes',
                importedByName: 'Notes Example',
            }),
            photo('SHOT', '2018-01-01 10:00:00', { subtype: 'screenshot', importedBy: 8 }),
            photo('CAM', '2018-01-02 10:00:00', { importedBy: 2 }),
            photo('OTHER', '2018-01-03 10:00:00', { importedBy: 3 }),
            photo('NONE', '2018-01-04 10:00:00', { importedBy: 5 }),
        ]);
        const origins = Object.fromEntries(
            (await getPhotoBasePoints()).map((p) => [p.uuid, p.fOrigin])
        );
        expect(origins).toEqual({
            APP: 'Screenshot',
            NAMED: 'Notes Example',
            SHOT: 'Screenshot',
            CAM: 'Camera',
            OTHER: 'Another app',
            NONE: 'Unknown',
        });
    });

    it('keeps how often each picture was opened', async () => {
        conn.query('DELETE FROM photos');
        await store([
            photo('ONCE', '2024-01-01 10:00:00', { views: 1 }),
            photo('OFTEN', '2024-01-02 10:00:00', { views: 61 }),
            photo('UNCOUNTED', '2024-01-03 10:00:00', { views: null }),
        ]);
        const views = Object.fromEntries(
            (await getPhotoBasePoints()).map((p) => [p.uuid, p.views])
        );
        expect(views.ONCE).toBe(1);
        expect(views.OFTEN).toBe(61);
        expect(Number.isNaN(views.UNCOUNTED)).toBe(true);
    });

    it('tallies Photos’ guesses per person, and follows one person’s over time', async () => {
        expect(await getGuessedAttributes()).toEqual(['age', 'gender']);
        const gender = await getFaceGuesses('gender');
        expect(gender.map((g) => [g.name, g.faces, Object.fromEntries(g.codes)])).toEqual([
            ['Alex Example', 3, { '1': 2, '2': 1 }],
            ['Sam', 1, { '2': 1 }],
        ]);
        const spot = (asset: string) => ({ asset, centerX: 0.5, centerY: 0.5, size: 0.1 });
        expect(await getGuessesOverTime('P-ALEX', 'age')).toEqual([
            { date: '2019-05-01', code: 3, asset: 'A', face: spot('A') },
            { date: '2019-06-01', code: 4, asset: 'B', face: spot('B') },
            { date: '2022-02-01', code: 4, asset: 'C', face: spot('C') },
        ]);
    });
});

describe('the faces page’s reads', () => {
    beforeEach(async () => {
        await store([
            photo('A', '2019-05-01 10:00:00'),
            photo('B', '2019-06-01 10:00:00'),
            photo('C', '2022-02-01 10:00:00'),
        ]);
        await storeFaces([
            face('F1', 'A', {
                personKey: 'P-ALEX',
                person: 'Alex Example',
                size: 0.2,
                roll: 0.3,
                yaw: -0.1,
                quality: 0.4,
                blur: 0.6,
                attributes: { age: 3, glasses: 3, face_mask: 0, smile: 2 },
            }),
            // Too small to enlarge: counted, not flipped through.
            face('F2', 'B', { personKey: 'P-ALEX', person: 'Alex Example', size: 0.03 }),
            face('F3', 'C', {
                personKey: 'P-ALEX',
                person: 'Alex Example',
                size: 0.15,
                attributes: { age: 4, smile: 1 },
            }),
            face('F4', 'A', {
                personKey: 'P-SAM',
                person: 'Sam',
                size: 0.1,
                print: Float32Array.from({ length: 128 }, (_, i) =>
                    i === 0 ? 0.6 : i === 1 ? 0.8 : 0
                ),
            }),
            face('F5', 'C', { personKey: 'P-SAM', person: 'Sam', size: 0.1 }),
            // Met once: a person of one face, and a face of nobody.
            face('F6', 'A', { personKey: 'P-PASSERBY', size: 0.12 }),
            face('F7', 'B', { size: 0.09 }),
        ]);
    });

    it('runs through a person’s faces in time, keeping the ones large enough', async () => {
        const { faces, total } = await getFlipFaces({ personKey: 'P-ALEX' }, 0.07);
        expect(total).toBe(3);
        expect(faces.map((f) => [f.uuid, f.asset, f.taken])).toEqual([
            ['F1', 'A', '2019-05-01 10:00:00'],
            ['F3', 'C', '2022-02-01 10:00:00'],
        ]);
        expect(faces[0]).toMatchObject({
            personKey: 'P-ALEX',
            size: 0.2,
            roll: 0.3,
            yaw: -0.1,
            quality: 0.4,
            blur: 0.6,
            attributes: { age: 3, glasses: 3, face_mask: 0, smile: 2 },
        });
        expect(faces[1].attributes).toEqual({ age: 4, smile: 1 });
    });

    it('runs through every face there is, the small ones left out', async () => {
        const { faces, total } = await getFlipFaces({ everyone: true }, 0.07);
        expect(total).toBe(7);
        expect(faces.map((f) => f.uuid)).toEqual(['F1', 'F4', 'F6', 'F7', 'F3', 'F5']);
    });

    it('sums each person up trait by trait, as Photos guessed or measured', async () => {
        expect((await getPeopleTraits()).map((p) => p.name)).toEqual(['Alex Example', 'Sam']);
        const people = await getPeopleTraits(1);
        expect(people.map((p) => [p.personKey, p.faces])).toEqual([
            ['P-ALEX', 3],
            ['P-SAM', 2],
            ['P-PASSERBY', 1],
        ]);
        const alex = people[0];
        expect(alex.face).toEqual({
            uuid: 'F1',
            asset: 'A',
            centerX: 0.5,
            centerY: 0.5,
            size: 0.2,
            roll: 0.3,
        });
        // Smiling on one of the two faces Photos judged; glasses on none of
        // one; ages 3 and 4. The head, on its one measured face.
        expect(alex.traits).toEqual({
            smile: { value: 0.5, faces: 2 },
            glasses: { value: 0, faces: 1 },
            covered: { value: 0, faces: 1 },
            age: { value: 3.5, faces: 2 },
            camera: { value: 0.1, faces: 1 },
            tilt: { value: 0.3, faces: 1 },
            close: { value: 0.15, faces: 3 },
        });
        // No guess about anyone's eyes: no trait at all, rather than a zero.
        expect(people[1].traits.eyes).toBeUndefined();
    });

    it('gathers the faces Photos met only once as a group of their own', async () => {
        expect(await getSeenOnceCount()).toBe(2);
        expect(await getFaceCount()).toBe(7);
        const { faces, total } = await getFlipFaces({ seenOnce: true }, 0.07);
        expect(total).toBe(2);
        expect(faces.map((f) => [f.uuid, f.personKey])).toEqual([
            ['F6', 'P-PASSERBY'],
            ['F7', null],
        ]);
    });

    it('gives every face in the photos of a group, with how often its person was met', async () => {
        const frames = await getFrames({ personKey: 'P-ALEX' });
        expect([...frames.keys()].sort()).toEqual(['A', 'B', 'C']);
        expect(
            frames
                .get('A')!
                .map((f) => [f.uuid, f.personKey, f.person, f.personFaces])
                .sort()
        ).toEqual([
            ['F1', 'P-ALEX', 'Alex Example', 3],
            ['F4', 'P-SAM', 'Sam', 2],
            ['F6', 'P-PASSERBY', null, 1],
        ]);
        expect(
            frames
                .get('B')!
                .map((f) => [f.uuid, f.personFaces])
                .sort()
        ).toEqual([
            ['F2', 3],
            ['F7', 1],
        ]);
    });

    it('gives the faces whose faceprint was read, with it', async () => {
        const printed = await getPrintedFaces();
        expect(printed.map((f) => [f.uuid, f.personKey, f.personFaces])).toEqual([
            ['F4', 'P-SAM', 2],
        ]);
        expect(printed[0].print).toHaveLength(128);
        expect(printed[0].attributes).toEqual({});
        expect(printed[0].yaw).toBeNull();
        expect(printed[0].camera).toBeNull();
        expect(printed[0].print[0]).toBeCloseTo(0.6, 5);
        expect(printed[0].print[1]).toBeCloseTo(0.8, 5);
    });

    it('reads nothing before a library with faces is dropped', async () => {
        conn.query('DROP TABLE photo_faces');
        expect(await getFlipFaces({ personKey: 'P-ALEX' }, 0.07)).toEqual({ faces: [], total: 0 });
        expect((await getFrames({ seenOnce: true })).size).toBe(0);
        expect(await getSeenOnceCount()).toBe(0);
        expect(await getFaceCount()).toBe(0);
        expect(await getPeopleTraits()).toEqual([]);
        expect(await getPrintedFaces()).toEqual([]);
    });
});

describe('reading a list column', () => {
    it('reads an Arrow vector by index, whatever its iterator yields', () => {
        // The browser build's vectors: get(i) gives the numbers, iterating does not.
        const vector = {
            length: 3,
            get: (i: number) => [0.5, -0.25, 1][i],
            *[Symbol.iterator]() {
                yield null;
            },
        };
        expect(Array.from(floats(vector)!)).toEqual([0.5, -0.25, 1]);
        expect(Array.from(floats([1, 2])!)).toEqual([1, 2]);
        expect(floats(null)).toBeNull();
        expect(floats('0.5,1')).toBeNull();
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
            { minute: 615, kind: 'photo', subtype: null, filename: 'A.HEIC', uuid: 'A' },
            { minute: 1110, kind: 'video', subtype: null, filename: 'B.HEIC', uuid: 'B' },
        ]);
    });
});
