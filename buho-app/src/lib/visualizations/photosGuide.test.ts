import { describe, expect, it } from 'vitest';
import type { FaceCard } from '#lib/data/queries/photosGuideQueries.ts';
import {
    CORE_DATA_EPOCH,
    EXAMPLE_PHOTO,
    LIBRARY_LINES,
    assetListing,
    censusRows,
    coreDataSeconds,
    faceListing,
    guessWords,
    offsetLabel,
    ordinal,
    percent,
    rankBy,
    sqlScalar,
    utcMoment,
} from './photosGuide';

// Every row here is invented: no real library, place or person.

const line = (lines: ReturnType<typeof assetListing>, key: string) =>
    lines.find((entry) => entry.key === key);

describe('Core Data dates', () => {
    it('counts seconds from 1 January 2001, UTC', () => {
        expect(coreDataSeconds('2001-01-01 00:00:00', 0)).toBe(0);
        // An hour ahead of UTC: one in the morning there is midnight in UTC.
        expect(coreDataSeconds('2001-01-01 01:00:00', 60)).toBe(0);
        expect(coreDataSeconds('2023-07-14 18:42:07', 120)).toBe(
            Date.UTC(2023, 6, 14, 16, 42, 7) / 1000 - CORE_DATA_EPOCH
        );
        // No offset recorded: the time is read as UTC.
        expect(coreDataSeconds('2001-01-02 00:00:00', null)).toBe(86_400);
    });

    it('words an instant and an offset the same in every locale', () => {
        expect(utcMoment(Date.UTC(2023, 6, 14, 16, 42, 7))).toBe('2023-07-14 16:42 UTC');
        expect(offsetLabel(120)).toBe('+02:00');
        expect(offsetLabel(-330)).toBe('−05:30');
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

    it('puts the picture back into ZASSET and the tables beside it', () => {
        const tables = lines.filter((entry) => entry.key === undefined && !entry.indent);
        expect(tables.map((entry) => entry.value)).toEqual([
            'ZASSET',
            'ZADDITIONALASSETATTRIBUTES',
            'ZCOMPUTEDASSETATTRIBUTES',
            'ZDETECTEDFACE',
        ]);
        expect(line(lines, 'ZDATECREATED')?.value).toBe(
            String(coreDataSeconds(EXAMPLE_PHOTO.timestamp, 120))
        );
        expect(line(lines, 'ZDATECREATED')?.note).toBe(
            '2023-07-14 16:42 UTC, in seconds from 2001'
        );
        expect(line(lines, 'ZTIMEZONEOFFSET')?.value).toBe('7200');
        expect(line(lines, 'ZTIMEZONEOFFSET')?.note).toBe('Time zone: +02:00, so 18:42 there');
        expect(line(lines, 'ZKINDSUBTYPE')?.note).toBe('2: a Live Photo');
        expect(lines.at(-1)?.value).toBe('2 rows for this picture');
    });

    it('marks what the app shows and what it keeps hidden', () => {
        const mark = (key: string) => line(lines, key)?.badge;
        expect(mark('ZDATECREATED')).toBe('Shown');
        expect(mark('ZFAVORITE')).toBe('Shown');
        expect(mark('ZOVERALLAESTHETICSCORE')).toBe('Hidden');
        expect(mark('ZVIEWCOUNT')).toBe('Hidden');
        expect(mark('ZFAILURESCORE')).toBe('Hidden');
        // A column the guide does not judge either way carries no mark.
        expect(mark('ZTIMEZONEOFFSET')).toBeUndefined();
    });

    it('writes −180 where no place was recorded, as the app does', () => {
        expect(line(lines, 'ZLATITUDE')?.value).toBe('-180');
        expect(line(lines, 'ZLATITUDE')?.note).toContain('no place');
        const located = assetListing({ ...EXAMPLE_PHOTO, lat: 10.5, lon: -20.25 });
        expect(line(located, 'ZLATITUDE')?.value).toBe('10.5');
        expect(line(located, 'ZLONGITUDE')?.value).toBe('-20.25');
    });

    it('says when no face was found, without a mark', () => {
        const none = assetListing({ ...EXAMPLE_PHOTO, faces: 0 });
        expect(none.at(-1)).toMatchObject({
            value: '0 rows for this picture',
            note: 'No face found',
        });
        expect(none.at(-1)?.badge).toBeUndefined();
    });

    it('names what the guide reads in the library folder, and what it does not', () => {
        const read = LIBRARY_LINES.filter((entry) => entry.badge === 'Read');
        const notRead = LIBRARY_LINES.filter((entry) => entry.badge === 'Not read');
        expect(read.map((entry) => entry.value)).toEqual([
            'database/Photos.sqlite',
            'database/Photos.sqlite-wal',
            'resources/derivatives/',
        ]);
        expect(notRead.map((entry) => entry.value)).toEqual(['originals/', '…']);
        expect(notRead.every((entry) => entry.muted)).toBe(true);
    });
});

describe('faceListing', () => {
    const face: FaceCard = {
        uuid: 'F',
        asset: 'A',
        date: '2023-07-14',
        centerX: 0.41234,
        centerY: 0.6,
        size: 0.12,
        personKey: 'P',
        person: null,
        personFaces: 10,
        attributes: { age: 5, gender: 2, skin_tone: 3, pose: 1, has_smile: 1 },
        personAges: 2,
        personGenders: 1,
    };

    it('prints where the face is, then each guess with its word where known', () => {
        const lines = faceListing(face);
        expect(lines[0].value).toBe('ZDETECTEDFACE');
        expect(lines.find((entry) => entry.key === 'ZCENTERX')?.value).toBe('0.4123');
        expect(lines.find((entry) => entry.key === 'ZAGETYPE')).toMatchObject({
            value: '5',
            note: 'Age: adult',
            badge: 'Hidden',
        });
        expect(lines.find((entry) => entry.key === 'ZGENDERTYPE')?.note).toBe('Gender: female');
        // No word is known for a skin tone code: it stays a number.
        expect(lines.find((entry) => entry.key === 'ZSKINTONETYPE')?.note).toBe(
            'Skin tone: code 3'
        );
        // Pose and the smile flag are not listed one by one.
        expect(lines.at(-1)?.value).toBe('… and 2 more guesses');
    });

    it('words a guess with its label', () => {
        expect(guessWords('glasses', 2)).toBe('Glasses: sunglasses');
        expect(guessWords('expression', 4)).toBe('Expression: code 4');
    });
});

describe('censusRows', () => {
    it('counts each guess by code, in the census order and in code order', () => {
        const rows = censusRows([
            { attribute: 'gender', code: 2, faces: 30 },
            { attribute: 'gender', code: 1, faces: 10 },
            { attribute: 'age', code: 5, faces: 3 },
            { attribute: 'pose', code: 1, faces: 99 }, // not in the census
            { attribute: 'smile', code: 1, faces: 0 },
        ]);
        expect(rows.map((row) => row.attribute)).toEqual(['age', 'gender']);
        expect(rows[1]).toMatchObject({ label: 'Gender', faces: 40 });
        expect(rows[1].segments).toEqual([
            { code: 1, word: 'Male', faces: 10, share: 0.25 },
            { code: 2, word: 'Female', faces: 30, share: 0.75 },
        ]);
    });

    it('names a code without a known word by its number', () => {
        const [row] = censusRows([{ attribute: 'skin_tone', code: 4, faces: 1 }]);
        expect(row.segments[0].word).toBe('Code 4');
    });

    it('tells apart two codes that share a word', () => {
        const [row] = censusRows([
            { attribute: 'age', code: 1, faces: 1 },
            { attribute: 'age', code: 2, faces: 1 },
            { attribute: 'age', code: 5, faces: 1 },
        ]);
        expect(row.segments.map((segment) => segment.word)).toEqual([
            'Baby or toddler (1)',
            'Baby or toddler (2)',
            'Adult',
        ]);
    });
});

describe('rankBy', () => {
    it('sorts the highest score first and puts the unscored last, in time order', () => {
        const sample = [
            { uuid: 'a', date: '2020-01-01', year: 2020, scores: { overall: 0.2 } },
            { uuid: 'b', date: '2021-01-01', year: 2021, scores: {} },
            { uuid: 'c', date: '2022-01-01', year: 2022, scores: { overall: 0.9 } },
            { uuid: 'd', date: '2019-01-01', year: 2019, scores: {} },
        ];
        expect(rankBy(sample, 'overall').map((photo) => photo.uuid)).toEqual(['c', 'a', 'b', 'd']);
        expect(sample[0].uuid).toBe('a');
    });
});

describe('wording', () => {
    it('rounds a share and never shows a small one as nothing', () => {
        expect(percent(0.391)).toBe(`${(39).toLocaleString()}%`);
        expect(percent(0.001)).toBe('<1%');
        expect(percent(0)).toBe('0%');
    });

    it('writes ranks in English', () => {
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(
            ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st'].map(
                (rank) => rank.replace(/^\d+/, (n) => Number(n).toLocaleString())
            )
        );
    });
});
