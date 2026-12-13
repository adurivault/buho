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
 *            `ZDETECTIONTYPE` that tells a pet's face from a person's;
 *            the app that imported each asset, a person's own uuid, and
 *            edits as a state (`ZADJUSTMENTSSTATE`) rather than a flag.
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
    orientation?: number;
    /** Photos 5 keeps a flag; photos8 a state, 2 or 3 once edited. */
    edited?: boolean;
    duration?: number;
    camera?: { make?: string; model?: string; lens?: string };
    /** photos8 only, like Photos 7+. */
    importedBy?: { app: string; name: string };
    /** Photos' own import code, `ZIMPORTEDBY`. */
    importCode?: number;
    /** photos8 only. */
    views?: number;
    /** By Photos column name, e.g. `ZOVERALLAESTHETICSCORE`. */
    scores?: Record<string, number>;
}

export interface InventedPerson {
    pk: number;
    fullName?: string | null;
    displayName?: string | null;
    /** photos8 only; photos5 people are keyed by their row. */
    uuid?: string;
    /** The face (its 1-based position in `faces`) Photos shows for them. */
    keyFace?: number;
}

export interface InventedFace {
    asset: number;
    person?: number | null;
    hidden?: boolean;
    /** 1 for a person, 3 or 4 for a pet; photos8 only. */
    detectionType?: number;
    center?: [number, number];
    size?: number;
    /** Head tilt and turn, in radians; photos8 only. */
    roll?: number;
    yaw?: number;
    /** Capture quality (-1 where not measured) and blur, 0 to 1; photos8 only. */
    quality?: number;
    blur?: number;
    /** The faceprint blob kept for the face, as `inventFaceprint` makes one; photos8 only. */
    print?: Uint8Array;
    /** Photos' guesses, by column name, e.g. `ZAGETYPE`. */
    attributes?: Record<string, number>;
}

/** The guesses about a face each layout carries. */
const FACE_ATTRIBUTE_COLUMNS = ['ZAGETYPE', 'ZGENDERTYPE', 'ZSMILETYPE', 'ZGLASSESTYPE'];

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

/**
 * A faceprint blob as Photos stores one: the 42-byte envelope, then 560-byte
 * blocks, the vector in block `at` (128 float32s from its 32nd byte) and
 * filler that makes no unit vector in the others.
 */
export function inventFaceprint(vector: number[], options: { blocks?: number; at?: number } = {}) {
    const blocks = options.blocks ?? 1;
    const at = options.at ?? 0;
    const bytes = new Uint8Array(42 + 560 * blocks).fill(0x7f);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0xface1111, true);
    view.setUint32(4, 5, true);
    view.setUint32(8, bytes.length, true);
    const start = 42 + 560 * at;
    vector.forEach((value, i) => view.setFloat32(start + 32 + i * 4, value, true));
    // The confidence, after the vector.
    view.setFloat32(start + 32 + vector.length * 4, 0.98, true);
    return bytes;
}

/** A unit vector of 128 numbers, all zero but `axis`, leaning towards `lean`. */
export function unitVector(axis: number, lean = 0, towards = (axis + 1) % 128): number[] {
    const vector = new Array<number>(128).fill(0);
    vector[axis] = Math.sqrt(1 - lean * lean);
    vector[towards] = lean;
    return vector;
}

export async function inventLibrary(
    layout: LibraryLayout,
    contents: { assets: InventedAsset[]; people?: InventedPerson[]; faces?: InventedFace[] }
): Promise<Database> {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    const photos8 = layout === 'photos8';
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
            ZCLOUDBATCHPUBLISHDATE TIMESTAMP, ZORIENTATION INTEGER,
            ${photos8 ? 'ZADJUSTMENTSSTATE' : 'ZHASADJUSTMENTS'} INTEGER,
            ZDURATION FLOAT,
            ${assetScores.map((c) => `${c} FLOAT`).join(', ')}
        );
        CREATE TABLE ZADDITIONALASSETATTRIBUTES (
            Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER, ZTIMEZONEOFFSET INTEGER,
            ZORIGINALFILENAME VARCHAR, ZCAMERACAPTUREDEVICE INTEGER, ZIMPORTEDBY INTEGER
            ${photos8 ? ', ZIMPORTEDBYBUNDLEIDENTIFIER VARCHAR, ZIMPORTEDBYDISPLAYNAME VARCHAR, ZVIEWCOUNT INTEGER' : ''}
        );
        CREATE TABLE ZEXTENDEDATTRIBUTES (
            Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER, ZCAMERAMAKE VARCHAR,
            ZCAMERAMODEL VARCHAR, ZLENSMODEL VARCHAR
        );
        CREATE TABLE ZCOMPUTEDASSETATTRIBUTES (
            Z_PK INTEGER PRIMARY KEY, ZASSET INTEGER,
            ${computedScores.map((c) => `${c} FLOAT`).join(', ')}
        );
        CREATE TABLE ZPERSON (
            Z_PK INTEGER PRIMARY KEY, ZFULLNAME VARCHAR, ZDISPLAYNAME VARCHAR, ZKEYFACE INTEGER
            ${photos8 ? ', ZPERSONUUID VARCHAR' : ''}
        );
        CREATE TABLE ZDETECTEDFACEPRINT (
            Z_PK INTEGER PRIMARY KEY, ZFACEPRINTVERSION INTEGER, ZFACE INTEGER, ZDATA BLOB
        );
        CREATE TABLE ZDETECTEDFACE (
            Z_PK INTEGER PRIMARY KEY, ZUUID VARCHAR, ${toAsset} INTEGER, ${toPerson} INTEGER,
            ZHIDDEN INTEGER, ZCENTERX FLOAT, ZCENTERY FLOAT, ZSIZE FLOAT,
            ${FACE_ATTRIBUTE_COLUMNS.map((c) => `${c} INTEGER`).join(', ')}
            ${photos8 ? ', ZDETECTIONTYPE INTEGER, ZROLL FLOAT, ZPOSEYAW FLOAT, ZQUALITY FLOAT, ZBLURSCORE FLOAT' : ''}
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
                ZCLOUDBATCHPUBLISHDATE, ZORIENTATION,
                ${photos8 ? 'ZADJUSTMENTSSTATE' : 'ZHASADJUSTMENTS'}, ZDURATION
                ${assetScores.map((c) => `, ${c}`).join('')})
             VALUES (${new Array(22 + assetScores.length).fill('?').join(', ')})`,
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
                a.orientation ?? 1,
                a.edited ? (photos8 ? 2 : 1) : 0,
                a.duration ?? 0,
                ...assetScores.map((c) => scores[c] ?? null),
            ]
        );
        const additional = [
            a.pk,
            a.pk,
            a.tzOffset === undefined ? 0 : a.tzOffset,
            a.originalFilename === undefined ? `IMG_${a.pk}.HEIC` : a.originalFilename,
            a.captureDevice ?? 0,
            a.importCode ?? null,
        ];
        if (photos8) {
            additional.push(a.importedBy?.app ?? null, a.importedBy?.name ?? null, a.views ?? 0);
        }
        db.run(
            `INSERT INTO ZADDITIONALASSETATTRIBUTES VALUES (${additional.map(() => '?').join(', ')})`,
            additional
        );
        db.run(`INSERT INTO ZEXTENDEDATTRIBUTES VALUES (?, ?, ?, ?, ?)`, [
            a.pk,
            a.pk,
            a.camera?.make ?? null,
            a.camera?.model ?? null,
            a.camera?.lens ?? null,
        ]);
        db.run(
            `INSERT INTO ZCOMPUTEDASSETATTRIBUTES VALUES (${new Array(2 + computedScores.length)
                .fill('?')
                .join(', ')})`,
            [a.pk, a.pk, ...computedScores.map((c) => scores[c] ?? null)]
        );
    }
    for (const p of contents.people ?? []) {
        const values = [p.pk, p.fullName ?? null, p.displayName ?? null, p.keyFace ?? null];
        if (photos8) values.push(p.uuid ?? `PERSON-${p.pk}`);
        db.run(`INSERT INTO ZPERSON VALUES (${values.map(() => '?').join(', ')})`, values);
    }
    (contents.faces ?? []).forEach((f, i) => {
        const values = [
            i + 1,
            `FACE-${i + 1}`,
            f.asset,
            f.person ?? null,
            f.hidden ? 1 : 0,
            f.center?.[0] ?? 0.5,
            f.center?.[1] ?? 0.5,
            f.size ?? 0.1,
            // Photos writes 0, not NULL, where it guessed nothing.
            ...FACE_ATTRIBUTE_COLUMNS.map((c) => f.attributes?.[c] ?? 0),
        ];
        if (photos8) {
            values.push(
                f.detectionType ?? 1,
                f.roll ?? 0,
                f.yaw ?? 0,
                f.quality ?? -1,
                f.blur ?? 0
            );
        }
        db.run(`INSERT INTO ZDETECTEDFACE VALUES (${values.map(() => '?').join(', ')})`, values);
        if (photos8 && f.print) {
            db.run(
                'INSERT INTO ZDETECTEDFACEPRINT (ZFACEPRINTVERSION, ZFACE, ZDATA) VALUES (15, ?, ?)',
                [i + 1, f.print]
            );
        }
    });
    return db;
}
