// @vitest-environment node
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import type { Database } from 'sql.js';
import { readDrop, routeEntries } from '../registry';
import { PHOTO_SCORES } from '#lib/types/photos.ts';
import type { ImportEntry } from '../types';
import { readPhotosLibrary, UnsupportedLibraryError } from './library';
import {
    inventFaceprint,
    inventLibrary,
    MISSING_IN_PHOTOS5,
    unitVector,
    type InventedAsset,
    type InventedFace,
    type LibraryLayout,
} from './library.testutil';

// In the app the wasm is served from our origin; in Node, sql.js reads it from
// the package itself.
vi.mock('sql.js/dist/sql-wasm-browser.wasm?url', () => ({
    default: path.resolve('node_modules/sql.js/dist/sql-wasm.wasm'),
}));

/** Every case below in one invented library. */
const ASSETS: InventedAsset[] = [
    {
        pk: 1,
        uuid: 'A-NOON',
        // 10:30 UTC, taken two hours east of it.
        created: '2024-07-14T10:30:00Z',
        tzOffset: 7200,
        lat: 10.5,
        lon: -30.25,
        favorite: true,
        orientation: 6,
        edited: true,
        camera: { make: 'Apple', model: 'iPhone 99', lens: 'back camera 4.2mm f/1.6' },
        // Photos keeps the name as the device showed it, direction mark included.
        importedBy: { app: 'com.example.camera', name: '\u200eCamera' },
        importCode: 1,
        views: 7,
        scores: {
            ZOVERALLAESTHETICSCORE: 0.8,
            ZCURATIONSCORE: 0.6,
            ZHARMONIOUSCOLORSCORE: 0.4,
            [MISSING_IN_PHOTOS5]: 0.3,
        },
    },
    {
        pk: 2,
        uuid: 'B-LATE',
        // 23:30 UTC, the next day five hours east of it.
        created: '2024-07-14T23:30:00Z',
        tzOffset: 5 * 3600,
        subtype: 10,
        originalFilename: null,
        filename: 'B-LATE.png',
    },
    {
        pk: 3,
        uuid: 'C-VIDEO',
        created: '2024-07-15T08:00:00Z',
        kind: 1,
        subtype: 101,
        duration: 12.5,
    },
    {
        pk: 4,
        uuid: 'D-SELFIE',
        created: '2024-07-16T08:00:00Z',
        captureDevice: 1,
        depth: 2,
        // Most computed scores are signed, and a 0 among them is a score.
        scores: { ZNOISESCORE: -0.25, ZFAILURESCORE: 0 },
    },
    {
        pk: 5,
        uuid: 'E-BURST-KEPT',
        created: '2024-07-17T08:00:00Z',
        burst: 'BURST-1',
        // 0 on the asset is Photos' "not scored".
        scores: { ZOVERALLAESTHETICSCORE: 0, ZPLEASANTLIGHTINGSCORE: 0.1 },
    },
    // Neither shows in the library: a burst frame not kept, and the trash.
    {
        pk: 6,
        uuid: 'F-BURST-FRAME',
        created: '2024-07-17T08:00:01Z',
        burst: 'BURST-1',
        visibility: 2,
    },
    { pk: 7, uuid: 'G-TRASHED', created: '2024-07-18T08:00:00Z', trashed: true },
    // No time zone recorded: read as UTC.
    { pk: 8, uuid: 'H-NO-ZONE', created: '2024-07-19T08:00:00Z', tzOffset: null },
    // A copy in a shared album, which Photos keeps out of the library even
    // where nothing else would.
    { pk: 9, uuid: 'I-SHARED', created: '2024-07-20T08:00:00Z', sharedAlbum: true },
    {
        pk: 10,
        uuid: 'J-SCREEN-RECORDING',
        created: '2024-07-21T08:00:00Z',
        kind: 1,
        subtype: 103,
        // Never scored: 0 on the asset, and a computed row left at 0 throughout.
        scores: Object.fromEntries(PHOTO_SCORES.map(({ column }) => [column, 0])),
    },
    // A pet's face, and nobody else's.
    { pk: 11, uuid: 'K-PET', created: '2024-07-22T08:00:00Z' },
    // An offset off the quarter hour, as Photos records for some cameras
    // whose clock drifted from the GPS time: kept as it is.
    { pk: 12, uuid: 'L-DRIFT', created: '2024-07-23T08:00:00Z', tzOffset: 7260 },
    // Put in the Hidden album: never read.
    { pk: 13, uuid: 'M-HIDDEN', created: '2024-07-24T08:00:00Z', hidden: true },
];

const PEOPLE = [
    { pk: 1, fullName: 'Alex Example', uuid: 'PERSON-ALEX', keyFace: 7 },
    { pk: 2, fullName: '', displayName: 'Sam' },
    { pk: 3, fullName: null, displayName: null },
    { pk: 4, fullName: 'Biscuit' },
];

const FACES: InventedFace[] = [
    {
        asset: 1,
        person: 1,
        center: [0.25, 0.75] as [number, number],
        size: 0.12,
        roll: 0.25,
        yaw: -0.5,
        quality: 0.4,
        blur: 0.25,
        print: inventFaceprint(unitVector(3, 0.6)),
        attributes: { ZAGETYPE: 3, ZGENDERTYPE: 2, ZSMILETYPE: 1 },
    },
    // A print in a layout not read yet: no vector rather than noise.
    { asset: 1, person: 1, print: inventFaceprint(unitVector(5).map((x) => x * 3)) },
    { asset: 1, person: 2 },
    // Detected, never named.
    { asset: 1, person: 3 },
    { asset: 1, person: null },
    // Hidden by the user: not a face.
    { asset: 1, person: 2, hidden: true },
    // Analysed: an age guessed, the smile left at 0 — not guessed. Its print
    // is the second of two blocks.
    {
        asset: 4,
        person: 1,
        attributes: { ZAGETYPE: 5, ZSMILETYPE: 0 },
        print: inventFaceprint(unitVector(7), { blocks: 2, at: 1 }),
    },
    { asset: 11, person: 4, detectionType: 4 },
];

const libraryOf = (layout: LibraryLayout) =>
    inventLibrary(layout, { assets: ASSETS, people: PEOPLE, faces: FACES });

describe.each(['photos5', 'photos8'] as const)('readPhotosLibrary on a %s library', (layout) => {
    const read = async () => {
        const db = await libraryOf(layout);
        try {
            return new Map(readPhotosLibrary(db).photos.map((row) => [row.uuid, row]));
        } finally {
            db.close();
        }
    };

    it('reads what the library shows: no trash, no burst frame left out, nothing hidden', async () => {
        const rows = await read();
        expect([...rows.keys()].sort()).toEqual([
            'A-NOON',
            'B-LATE',
            'C-VIDEO',
            'D-SELFIE',
            'E-BURST-KEPT',
            'H-NO-ZONE',
            'J-SCREEN-RECORDING',
            'K-PET',
            'L-DRIFT',
        ]);
    });

    it('stores the wall clock where the photo was taken', async () => {
        const rows = await read();
        expect(rows.get('A-NOON')).toMatchObject({
            timestamp: '2024-07-14 12:30:00',
            date: '2024-07-14',
            utcOffsetMinutes: 120,
        });
        // Past midnight there, so the next day.
        expect(rows.get('B-LATE')).toMatchObject({
            timestamp: '2024-07-15 04:30:00',
            date: '2024-07-15',
        });
        expect(rows.get('H-NO-ZONE')).toMatchObject({
            timestamp: '2024-07-19 08:00:00',
            utcOffsetMinutes: null,
        });
        expect(rows.get('L-DRIFT')).toMatchObject({
            timestamp: '2024-07-23 10:01:00',
            utcOffsetMinutes: 121,
        });
    });

    it('reads places, with Photos’ “no location” as none', async () => {
        const rows = await read();
        expect(rows.get('A-NOON')).toMatchObject({ lat: 10.5, lon: -30.25 });
        expect(rows.get('C-VIDEO')).toMatchObject({ lat: null, lon: null });
    });

    it('tells the kinds of shot apart', async () => {
        const rows = await read();
        expect(rows.get('A-NOON')).toMatchObject({
            kind: 'photo',
            subtype: null,
            favorite: true,
            filename: 'IMG_1.HEIC',
        });
        expect(rows.get('B-LATE')).toMatchObject({ subtype: 'screenshot', filename: 'B-LATE.png' });
        expect(rows.get('C-VIDEO')).toMatchObject({ kind: 'video', subtype: 'slow-mo' });
        expect(rows.get('D-SELFIE')).toMatchObject({ selfie: true, portrait: true, burst: false });
        expect(rows.get('E-BURST-KEPT')).toMatchObject({ burst: true, selfie: false });
        expect(rows.get('J-SCREEN-RECORDING')).toMatchObject({
            kind: 'video',
            subtype: 'screen-recording',
        });
    });

    it('counts faces and names the people, once each', async () => {
        const rows = await read();
        expect(rows.get('A-NOON')).toMatchObject({ faces: 5, people: ['Alex Example', 'Sam'] });
        expect(rows.get('D-SELFIE')).toMatchObject({ faces: 1, people: ['Alex Example'] });
        expect(rows.get('C-VIDEO')).toMatchObject({ faces: 0, people: [] });
    });

    it('leaves pets out of the faces and the people', async () => {
        const pet = (await read()).get('K-PET');
        if (layout === 'photos8') {
            expect(pet).toMatchObject({ faces: 0, people: [] });
        } else {
            // Photos 5 told no pet from a person, and neither can we.
            expect(pet).toMatchObject({ faces: 1, people: ['Biscuit'] });
        }
    });

    it('reads the scores this version computes, and only those', async () => {
        const scores = (await read()).get('A-NOON')!.scores;
        expect(scores).toMatchObject({ overall: 0.8, curation: 0.6, harmonious_color: 0.4 });
        expect(scores.well_timed_shot).toBe(layout === 'photos5' ? undefined : 0.3);
        expect(scores.noise).toBeUndefined();
    });

    it('reads the camera, the app that imported it, and what was done with it', async () => {
        const rows = await read();
        expect(rows.get('A-NOON')).toMatchObject({
            orientation: 6,
            edited: true,
            cameraMake: 'Apple',
            cameraModel: 'iPhone 99',
            lens: 'back camera 4.2mm f/1.6',
            importedByApp: layout === 'photos8' ? 'com.example.camera' : null,
            importedByName: layout === 'photos8' ? 'Camera' : null,
            importedBy: 1,
            views: layout === 'photos8' ? 7 : null,
            durationSeconds: null,
        });
        expect(rows.get('B-LATE')).toMatchObject({
            edited: false,
            cameraModel: null,
            importedBy: null,
        });
        expect(rows.get('C-VIDEO')).toMatchObject({ durationSeconds: 12.5 });
    });

    it('counts the frames of a burst, the hidden ones included', async () => {
        const rows = await read();
        expect(rows.get('E-BURST-KEPT')).toMatchObject({ burst: true, burstFrames: 2 });
        expect(rows.get('A-NOON')).toMatchObject({ burst: false, burstFrames: null });
    });

    it('keeps each face, its person, its place in the photo and Photos’ guesses', async () => {
        const db = await libraryOf(layout);
        const { faces } = readPhotosLibrary(db);
        db.close();
        // Hidden faces, pets' (photos8), and those of photos not shown are left out.
        expect(faces.filter((f) => f.asset === 'A-NOON')).toHaveLength(5);
        const alex = layout === 'photos8' ? 'PERSON-ALEX' : 'person-1';
        expect(faces[0]).toEqual({
            source: 'apple-photos',
            uuid: 'FACE-1',
            asset: 'A-NOON',
            personKey: alex,
            person: 'Alex Example',
            keyFace: false,
            centerX: 0.25,
            centerY: 0.75,
            size: 0.12,
            // Photos 5 keeps no head pose here.
            roll: layout === 'photos8' ? 0.25 : null,
            yaw: layout === 'photos8' ? -0.5 : null,
            quality: layout === 'photos8' ? 0.4 : null,
            blur: layout === 'photos8' ? 0.25 : null,
            print: layout === 'photos8' ? expect.any(Float32Array) : null,
            attributes: { age: 3, gender: 2, smile: 1 },
        });
        if (layout === 'photos8') {
            // The faceprint: a unit vector, read as it was written.
            expect(faces[0].print![3]).toBeCloseTo(0.8, 5);
            expect(faces[0].print![4]).toBeCloseTo(0.6, 5);
            expect(faces.find((f) => f.uuid === 'FACE-2')?.print).toBeNull();
            expect(faces.find((f) => f.asset === 'D-SELFIE')?.print?.[7]).toBeCloseTo(1, 5);
        }
        const key = faces.find((f) => f.asset === 'D-SELFIE');
        expect(key).toMatchObject({ personKey: alex, keyFace: true, attributes: { age: 5 } });
        // A face Photos never analysed: 0 in every code, so no guess at all.
        expect(faces.find((f) => f.uuid === 'FACE-2')?.attributes).toEqual({});
        // Photos writes -1 for a capture it did not measure.
        expect(faces.find((f) => f.uuid === 'FACE-2')?.quality).toBeNull();
        // Grouped under a person nobody named yet.
        expect(faces.filter((f) => f.person === null && f.personKey !== null)).toHaveLength(1);
    });

    it('keeps signed scores, and drops the ones Photos left unscored', async () => {
        const rows = await read();
        expect(rows.get('D-SELFIE')!.scores).toEqual({ noise: -0.25, failure: 0 });
        expect(rows.get('E-BURST-KEPT')!.scores).toEqual({ pleasant_lighting: 0.1 });
        expect(rows.get('J-SCREEN-RECORDING')!.scores).toEqual({});
    });
});

describe('readPhotosLibrary on something else', () => {
    it('refuses a database with no asset table', async () => {
        const db = await inventLibrary('photos8', { assets: [] });
        db.run('DROP TABLE ZASSET');
        expect(() => readPhotosLibrary(db)).toThrow(UnsupportedLibraryError);
        db.close();
    });
});

/** A dropped file, backed by bytes in memory. */
function entry(path: string, bytes: Uint8Array): ImportEntry {
    return {
        path,
        name: path.split('/').pop()!,
        binary: true,
        peek: async () => '',
        text: async () => '',
        bytes: async () => bytes,
    };
}

describe('the apple-photos source', () => {
    const bytesOf = async () => {
        const db: Database = await libraryOf('photos8');
        const bytes = db.export();
        db.close();
        return bytes;
    };

    it('claims the database and its log, and nothing else in the folder', async () => {
        const bytes = await bytesOf();
        const { matched, unmatched } = await routeEntries([
            entry('Photos Library.photoslibrary/database/Photos.sqlite', bytes),
            entry('Photos Library.photoslibrary/database/Photos.sqlite-wal', new Uint8Array()),
            entry('Photos Library.photoslibrary/database/search/psi.sqlite', new Uint8Array()),
        ]);
        expect([...matched.keys()].map((parser) => parser.id)).toEqual(['apple-photos']);
        expect([...matched.values()][0].map((e) => e.name)).toEqual([
            'Photos.sqlite',
            'Photos.sqlite-wal',
        ]);
        expect(unmatched).toEqual([]);
    });

    it('turns a dropped database into photos', async () => {
        const drop = await readDrop([entry('Photos.sqlite', await bytesOf())]);
        expect(drop.failedParsers).toEqual([]);
        expect(drop.photos).toHaveLength(9);
        expect(drop.photos.every((row) => row.source === 'apple-photos')).toBe(true);
        expect(drop.photoFaces).toHaveLength(6);
    });
});
