/**
 * Small, invented Apple Photos libraries, built in memory for the tests.
 *
 * Like the other binary formats, there is no fixture file: the database is
 * built in code from the few tables and columns Buho reads, so a reader can
 * see what is exercised. Two layouts, the ones `library.ts` has to tell apart:
 *
 *   photos5  Photos 5 (macOS 10.15): `ZGENERICASSET`, faces through
 *            `ZASSET`/`ZPERSON`, and a computed score missing.
 *   photos8  Photos 8 and later (macOS 13+): `ZASSET`, faces through
 *            `ZASSETFORFACE`/`ZPERSONFORFACE`, each with the
 *            `ZDETECTIONTYPE` that tells a pet's face from a person's.
 *
 * The names are those osxphotos reads; the values are made up. Test-only
 * (Node): nothing in the app imports this.
 */
import initSqlJs, { type Database } from 'sql.js';
import { PHOTO_SCORES } from '#lib/types/photos.ts';

export type LibraryLayout = 'photos5' | 'photos8';

export interface InventedAsset {
    pk: number;
    uuid: string;
    /** UTC instant, ISO 8601. */
    created: string;
    /** Seconds east of UTC, as Photos stores it. */
    tzOffset?: number | null;
    kind?: 0 | 1;
    subtype?: number;
    filename?: string;
    originalFilename?: string | null;
    width?: number;
    height?: number;
    lat?: number;
    lon?: number;
    favorite?: boolean;
    hidden?: boolean;
    trashed?: boolean;
    visibility?: number;
    /** A copy in a shared album: it carries the album's publish date. */
    sharedAlbum?: boolean;
    burst?: string | null;
    depth?: number;
    captureDevice?: number;
    /** By Photos column name, e.g. `ZOVERALLAESTHETICSCORE`. */
    scores?: Record<string, number>;
}

export interface InventedPerson {
    pk: number;
    fullName?: string | null;
    displayName?: string | null;
}

export interface InventedFace {
    asset: number;
    person?: number | null;
    hidden?: boolean;
    /** 1 for a person, 3 or 4 for a pet; photos8 only. */
    detectionType?: number;
}

/** Scores stored on the asset itself; the rest are computed attributes. */
const ON_ASSET = new Set([
    'ZOVERALLAESTHETICSCORE',
    'ZCURATIONSCORE',
    'ZPROMOTIONSCORE',
    'ZHIGHLIGHTVISIBILITYSCORE',
]);

/** A score the photos5 layout lacks, to exercise a column that is not there. */
export const MISSING_IN_PHOTOS5 = 'ZWELLTIMEDSHOTSCORE';

const CORE_DATA_EPOCH = 978_307_200;

export async function inventLibrary(
    layout: LibraryLayout,
    contents: { assets: InventedAsset[]; people?: InventedPerson[]; faces?: InventedFace[] }
): Promise<Database> {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    const assetTable = layout === 'photos5' ? 'ZGENERICASSET' : 'ZASSET';
    const [toAsset, toPerson] =
        layout === 'photos5' ? ['ZASSET', 'ZPERSON'] : ['ZASSETFORFACE', 'ZPERSONFORFACE'];
    const assetScores = PHOTO_SCORES.map((s) => s.column).filter((c) => ON_ASSET.has(c));
    const computedScores = PHOTO_SCORES.map((s) => s.column).filter(
        (c) => !ON_ASSET.has(c) && !(layout === 'photos5' && c === MISSING_IN_PHOTOS5)
    );

    db.run(`
        CREATE TABLE ${assetTable} (
            Z_PK INTEGER PRIMARY KEY, Z_ENT INTEGER, ZUUID VARCHAR, ZDATECREATED TIMESTAMP,
            ZKIND INTEGER, ZKINDSUBTYPE INTEGER, ZFILENAME VARCHAR, ZWIDTH INTEGER,
            ZHEIGHT INTEGER, ZLATITUDE FLOAT, ZLONGITUDE FLOAT, ZFAVORITE INTEGER,
            ZHIDDEN INTEGER, ZTRASHEDSTATE INTEGER, ZVISIBILITYSTATE INTEGER,
            ZAVALANCHEUUID VARCHAR, ZDEPTHTYPE INTEGER, ZADDITIONALATTRIBUTES INTEGER,
            ZCLOUDBATCHPUBLISHDATE TIMESTAMP,
            ${assetScores.map((c) => `${c} FLOAT`).join(', ')}
        );
        CREATE TABLE ZADDITIONALASSETATTRIBUTES (
            Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER, ZTIMEZONEOFFSET INTEGER,
            ZORIGINALFILENAME VARCHAR, ZCAMERACAPTUREDEVICE INTEGER
        );
        CREATE TABLE ZCOMPUTEDASSETATTRIBUTES (
            Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER,
            ${computedScores.map((c) => `${c} FLOAT`).join(', ')}
        );
        CREATE TABLE ZPERSON (Z_PK INTEGER PRIMARY KEY, ZFULLNAME VARCHAR, ZDISPLAYNAME VARCHAR);
        CREATE TABLE ZDETECTEDFACE (
            Z_PK INTEGER PRIMARY KEY, ${toAsset} INTEGER, ${toPerson} INTEGER, ZHIDDEN INTEGER
            ${layout === 'photos8' ? ', ZDETECTIONTYPE INTEGER' : ''}
        );
        -- Present in every real library and read by nothing here.
        CREATE TABLE ZGENERICALBUM (Z_PK INTEGER PRIMARY KEY, ZTITLE VARCHAR);
    `);

    for (const a of contents.assets) {
        const scores = a.scores ?? {};
        db.run(
            `INSERT INTO ${assetTable} (Z_PK, Z_ENT, ZUUID, ZDATECREATED, ZKIND, ZKINDSUBTYPE,
                ZFILENAME, ZWIDTH, ZHEIGHT, ZLATITUDE, ZLONGITUDE, ZFAVORITE, ZHIDDEN,
                ZTRASHEDSTATE, ZVISIBILITYSTATE, ZAVALANCHEUUID, ZDEPTHTYPE, ZADDITIONALATTRIBUTES,
                ZCLOUDBATCHPUBLISHDATE ${assetScores.map((c) => `, ${c}`).join('')})
             VALUES (${new Array(19 + assetScores.length).fill('?').join(', ')})`,
            [
                a.pk,
                3,
                a.uuid,
                Date.parse(a.created) / 1000 - CORE_DATA_EPOCH,
                a.kind ?? 0,
                a.subtype ?? 0,
                a.filename ?? `${a.uuid}.jpeg`,
                a.width ?? 4032,
                a.height ?? 3024,
                a.lat ?? -180,
                a.lon ?? -180,
                a.favorite ? 1 : 0,
                a.hidden ? 1 : 0,
                a.trashed ? 1 : 0,
                a.visibility ?? 0,
                a.burst ?? null,
                a.depth ?? 0,
                a.pk,
                // Published a minute after it was taken.
                a.sharedAlbum ? Date.parse(a.created) / 1000 - CORE_DATA_EPOCH + 60 : null,
                ...assetScores.map((c) => scores[c] ?? null),
            ]
        );
        db.run(`INSERT INTO ZADDITIONALASSETATTRIBUTES VALUES (?, ?, ?, ?, ?)`, [
            a.pk,
            a.pk,
            a.tzOffset === undefined ? 0 : a.tzOffset,
            a.originalFilename === undefined ? `IMG_${a.pk}.HEIC` : a.originalFilename,
            a.captureDevice ?? 0,
        ]);
        db.run(
            `INSERT INTO ZCOMPUTEDASSETATTRIBUTES VALUES (${new Array(2 + computedScores.length)
                .fill('?')
                .join(', ')})`,
            [a.pk, a.pk, ...computedScores.map((c) => scores[c] ?? null)]
        );
    }
    for (const p of contents.people ?? []) {
        db.run(`INSERT INTO ZPERSON VALUES (?, ?, ?)`, [
            p.pk,
            p.fullName ?? null,
            p.displayName ?? null,
        ]);
    }
    (contents.faces ?? []).forEach((f, i) => {
        const values = [i + 1, f.asset, f.person ?? null, f.hidden ? 1 : 0];
        if (layout === 'photos8') values.push(f.detectionType ?? 1);
        db.run(`INSERT INTO ZDETECTEDFACE VALUES (${values.map(() => '?').join(', ')})`, values);
    });
    return db;
}
