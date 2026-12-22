// The photos guide's reads, against the real engine, over an invented library:
// no real picture, place or person.
import { beforeEach, describe, expect, it } from 'vitest';
import { useHeadlessEngine } from '../db/headless.testutil';
import { PHOTO_FACES_TABLE, PHOTOS_TABLE, dropTable, insertRows } from '../db';
import { face, photo } from '../db/photos.testutil';
import {
    getFaceCard,
    getFaceSummary,
    getOpened,
    getOverallLadder,
    getOverallSpread,
    getPhotoDays,
    getPhotoGuideSummary,
    getRandomPhotoUuid,
    getScoreSample,
    getScoresPresent,
    getStoredPhotoRow,
    getTopPhotoUuid,
} from './photosGuideQueries';

useHeadlessEngine();

beforeEach(async () => {
    await dropTable('photos');
    await dropTable('photo_faces');
    await insertRows(PHOTOS_TABLE, [
        photo('A', '2024-01-05 08:15:30', {
            views: 12,
            shares: 2,
            faces: 2,
            favorite: true,
            scores: { overall: 0.8, curation: 0.5, failure: -0.5 },
        }),
        photo('B', '2024-01-05 19:45:00', { kind: 'video', views: 0 }),
        photo('C', '2024-01-05 12:00:00', { subtype: 'screenshot', views: 3 }),
        photo('D', '2024-03-02 10:00:00', {
            burst: true,
            burstFrames: 7,
            scores: { overall: 0.3 },
        }),
        photo('E', '2025-06-01 09:00:00', {
            utcOffsetMinutes: null,
            lat: 12.5,
            lon: -3.25,
            scores: { overall: 0.5, pleasant_composition: 0.1 },
        }),
    ]);
});

describe('the library as a whole', () => {
    it('counts photos and videos, and the first and last day', async () => {
        expect(await getPhotoGuideSummary()).toEqual({
            photos: 4,
            videos: 1,
            firstDate: '2024-01-05',
            lastDate: '2025-06-01',
        });
    });
});

describe('one picture', () => {
    it('reads back one picture as it was stored', async () => {
        expect(await getStoredPhotoRow('A')).toMatchObject({
            uuid: 'A',
            timestamp: '2024-01-05 08:15:30',
            utcOffsetMinutes: 60,
            favorite: true,
            views: 12,
            shares: 2,
            faces: 2,
            scores: { overall: 0.8, curation: 0.5, failure: -0.5 },
        });
        expect(await getStoredPhotoRow('E')).toMatchObject({
            utcOffsetMinutes: null,
            lat: 12.5,
            lon: -3.25,
            scores: { overall: 0.5, pleasant_composition: 0.1 },
        });
        expect(await getStoredPhotoRow('nope')).toBeNull();
    });

    it('finds the picture with the highest overall score, and a photo at random', async () => {
        expect(await getTopPhotoUuid()).toBe('A');
        // A random pick is never the video.
        for (let i = 0; i < 5; i++) expect(await getRandomPhotoUuid()).not.toBe('B');
    });
});

describe('view counts', () => {
    it('counts the pictures at zero and lists the highest counts first', async () => {
        const opened = await getOpened(2);
        expect(opened).toMatchObject({ counted: 3, never: 1 });
        expect(opened.top).toEqual([
            { uuid: 'A', date: '2024-01-05', kind: 'photo', views: 12 },
            { uuid: 'C', date: '2024-01-05', kind: 'photo', views: 3 },
        ]);
    });
});

describe('faces', () => {
    it('reads nothing while the library has no faces', async () => {
        expect(await getFaceSummary()).toBeNull();
        expect(await getFaceCard()).toBeNull();
    });

    describe('with faces', () => {
        beforeEach(async () => {
            await insertRows(PHOTO_FACES_TABLE, [
                // One person, three faces, guessed two ages and one gender.
                face('F1', 'A', {
                    personKey: 'P1',
                    person: 'Alex Example',
                    keyFace: true,
                    size: 0.2,
                    attributes: { age: 5, gender: 1, smile: 2 },
                }),
                face('F2', 'D', {
                    personKey: 'P1',
                    person: 'Alex Example',
                    size: 0.3,
                    attributes: { age: 4, gender: 1 },
                }),
                face('F3', 'E', {
                    personKey: 'P1',
                    person: 'Alex Example',
                    attributes: { age: 5 },
                }),
                // Someone nobody named, and a face never analysed.
                face('F4', 'A', { personKey: 'P2', attributes: { gender: 2 } }),
                face('F5', 'E'),
            ]);
        });

        it('counts the faces, the pictures, the people and the names', async () => {
            expect(await getFaceSummary()).toEqual({
                faces: 5,
                pictures: 3,
                people: 2,
                named: 1,
            });
        });

        it('shows the face the app picked for the person with the most faces', async () => {
            const card = await getFaceCard('top');
            expect(card).toMatchObject({
                uuid: 'F1',
                asset: 'A',
                date: '2024-01-05',
                person: 'Alex Example',
                personFaces: 3,
                personAges: 2,
                personGenders: 1,
                attributes: { age: 5, gender: 1, smile: 2 },
            });
        });

        it('picks a random face only among the analysed ones', async () => {
            for (let i = 0; i < 5; i++) {
                expect((await getFaceCard('random'))?.uuid).not.toBe('F5');
            }
        });
    });
});

describe('the scores', () => {
    it('spreads the overall score over equal bins, with its median', async () => {
        const spread = await getOverallSpread(10);
        expect(spread.scored).toBe(3);
        expect(spread.counts).toHaveLength(10);
        expect(spread.counts[3]).toBe(1); // 0.3
        expect(spread.counts[5]).toBe(1); // 0.5
        expect(spread.counts[8]).toBe(1); // 0.8
        expect(spread.median).toBeCloseTo(0.5);
    });

    it('takes pictures at even steps of the ranking, lowest first, both ends included', async () => {
        expect(await getOverallLadder(2)).toEqual([
            { uuid: 'D', date: '2024-03-02', score: 0.3, below: 0 },
            { uuid: 'A', date: '2024-01-05', score: 0.8, below: 1 },
        ]);
        const all = await getOverallLadder(12);
        expect(all.map((photo) => photo.uuid)).toEqual(['D', 'E', 'A']);
        expect(all[1].below).toBe(0.5);
    });

    it('says which scores the library carries', async () => {
        expect(await getScoresPresent(['overall', 'interaction', 'failure'])).toEqual([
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
});

describe('a window', () => {
    const range = { startDate: '2024-03-01', endDate: '2025-12-31' };

    it('counts the pictures of every day', async () => {
        expect(await getPhotoDays()).toEqual([
            { date: '2024-01-05', value: 3 },
            { date: '2024-03-02', value: 1 },
            { date: '2025-06-01', value: 1 },
        ]);
    });

    it('narrows every figure to the pictures taken in it', async () => {
        expect(await getPhotoGuideSummary(range)).toEqual({
            photos: 2,
            videos: 0,
            firstDate: '2024-03-02',
            lastDate: '2025-06-01',
        });
        expect(await getTopPhotoUuid(range)).toBe('E');
        expect(['D', 'E']).toContain(await getRandomPhotoUuid(range));
        expect(await getOpened(30, range)).toEqual({ counted: 0, never: 0, top: [] });
        expect(await getOverallSpread(10, range)).toMatchObject({ scored: 2, median: 0.4 });
        expect((await getOverallLadder(12, range)).map((one) => one.uuid)).toEqual(['D', 'E']);
        expect((await getScoreSample(['overall'], 100, range)).map((one) => one.uuid)).toEqual([
            'D',
            'E',
        ]);
        expect(await getScoresPresent(['curation', 'overall'], range)).toEqual(['overall']);
    });

    it('finds the faces by the date of their picture', async () => {
        await insertRows(PHOTO_FACES_TABLE, [
            face('F1', 'A', { personKey: 'P1', keyFace: true, attributes: { age: 5 } }),
            face('F2', 'A', { personKey: 'P1', attributes: { age: 4 } }),
            face('F3', 'D', { personKey: 'P2', attributes: { age: 3 } }),
        ]);
        expect(await getFaceSummary(range)).toMatchObject({ faces: 1, pictures: 1, people: 1 });
        for (const pick of ['top', 'random'] as const) {
            expect(await getFaceCard(pick, range)).toMatchObject({ uuid: 'F3', personFaces: 1 });
        }
    });
});
