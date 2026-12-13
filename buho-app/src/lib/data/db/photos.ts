import { FACE_ATTRIBUTES, PHOTO_SCORES, type PhotoFace, type PhotoRow } from '#lib/types/photos.ts';
import { insertStaged } from './client';
import type { StagedTable } from './staging';

/** One column per score Photos computes, `score_<id>`. */
const SCORE_COLUMNS = PHOTO_SCORES.map(({ id }) => `score_${id}`);

/** Columns of `photos`, in schema order. */
export const PHOTOS_COLUMNS = [
    'source',
    'uuid',
    'timestamp',
    'date',
    'utc_offset_min',
    'kind',
    'subtype',
    'filename',
    'width',
    'height',
    'lat',
    'lon',
    'favorite',
    'selfie',
    'portrait',
    'burst',
    'burst_frames',
    'orientation',
    'edited',
    'duration_s',
    'camera_make',
    'camera_model',
    'lens',
    'imported_by_app',
    'imported_by_name',
    'imported_by',
    'views',
    'plays',
    'shares',
    'faces',
    'people',
    ...SCORE_COLUMNS,
].join(', ');

/**
 * Move staged rows into `photos`, skipping those already stored.
 *
 * A library's own id for an asset survives edits, moves between albums and a
 * second drop of the same library, so it is the key — scoped to the library's
 * source, in case another one ever mints the same ids.
 */
export function photosDedupeSql(target: string, staging: string): string {
    return `
        INSERT INTO ${target} (${PHOTOS_COLUMNS})
        SELECT ${PHOTOS_COLUMNS} FROM ${staging} t
        WHERE NOT EXISTS (
            SELECT 1 FROM ${target} p WHERE p.source = t.source AND p.uuid = t.uuid
        )
        QUALIFY ROW_NUMBER() OVER (PARTITION BY t.source, t.uuid) = 1
    `;
}

/** The table's staging spec — exported so the headless test runs the real one. */
export const PHOTOS_TABLE: StagedTable<PhotoRow> = {
    table: 'photos',
    schema: `
        source VARCHAR,
        uuid VARCHAR,
        timestamp TIMESTAMP,
        date DATE,
        utc_offset_min INTEGER,
        kind VARCHAR,
        subtype VARCHAR,
        filename VARCHAR,
        width INTEGER,
        height INTEGER,
        lat DOUBLE,
        lon DOUBLE,
        favorite BOOLEAN,
        selfie BOOLEAN,
        portrait BOOLEAN,
        burst BOOLEAN,
        burst_frames INTEGER,
        orientation INTEGER,
        edited BOOLEAN,
        duration_s DOUBLE,
        camera_make VARCHAR,
        camera_model VARCHAR,
        lens VARCHAR,
        imported_by_app VARCHAR,
        imported_by_name VARCHAR,
        imported_by INTEGER,
        views INTEGER,
        plays INTEGER,
        shares INTEGER,
        faces INTEGER,
        people VARCHAR[],
        ${SCORE_COLUMNS.map((column) => `${column} DOUBLE`).join(',\n        ')}
    `,
    columns: PHOTOS_COLUMNS,
    toRecord: (row: PhotoRow) => ({
        source: row.source,
        uuid: row.uuid,
        timestamp: row.timestamp,
        date: row.date,
        utc_offset_min: row.utcOffsetMinutes,
        kind: row.kind,
        subtype: row.subtype,
        filename: row.filename,
        width: row.width,
        height: row.height,
        lat: row.lat,
        lon: row.lon,
        favorite: row.favorite,
        selfie: row.selfie,
        portrait: row.portrait,
        burst: row.burst,
        burst_frames: row.burstFrames,
        orientation: row.orientation,
        edited: row.edited,
        duration_s: row.durationSeconds,
        camera_make: row.cameraMake,
        camera_model: row.cameraModel,
        lens: row.lens,
        imported_by_app: row.importedByApp,
        imported_by_name: row.importedByName,
        imported_by: row.importedBy,
        views: row.views,
        plays: row.plays,
        shares: row.shares,
        faces: row.faces,
        people: row.people,
        ...Object.fromEntries(
            PHOTO_SCORES.map(({ id }) => [`score_${id}`, row.scores[id] ?? null])
        ),
    }),
    dedupeSql: photosDedupeSql,
};

/**
 * Insert photos, **appending** to whatever is already there: a second library,
 * or the same one dropped again once it has grown.
 *
 * @throws {Error} If database is not initialized.
 */
export async function insertPhotos(rows: PhotoRow[]): Promise<void> {
    await insertStaged(PHOTOS_TABLE, rows);
}

/** One column per guess Photos makes about a face, `attr_<id>`. */
const ATTRIBUTE_COLUMNS = FACE_ATTRIBUTES.map(({ id }) => `attr_${id}`);

/** Columns of `photo_faces`, in schema order. */
export const PHOTO_FACES_COLUMNS = [
    'source',
    'uuid',
    'asset',
    'person_key',
    'person',
    'key_face',
    'center_x',
    'center_y',
    'size',
    'roll',
    'yaw',
    'quality',
    'blur',
    'print',
    ...ATTRIBUTE_COLUMNS,
].join(', ');

/** Faces are keyed like photos: the library's own id, within its source. */
export function photoFacesDedupeSql(target: string, staging: string): string {
    return `
        INSERT INTO ${target} (${PHOTO_FACES_COLUMNS})
        SELECT ${PHOTO_FACES_COLUMNS} FROM ${staging} t
        WHERE NOT EXISTS (
            SELECT 1 FROM ${target} f WHERE f.source = t.source AND f.uuid = t.uuid
        )
        QUALIFY ROW_NUMBER() OVER (PARTITION BY t.source, t.uuid) = 1
    `;
}

/**
 * The faces in the photos, beside the `photos` table rather than in it: a
 * photo can hold a dozen, and each carries where it sits and what Photos
 * guessed about it.
 */
export const PHOTO_FACES_TABLE: StagedTable<PhotoFace> = {
    table: 'photo_faces',
    schema: `
        source VARCHAR,
        uuid VARCHAR,
        asset VARCHAR,
        person_key VARCHAR,
        person VARCHAR,
        key_face BOOLEAN,
        center_x DOUBLE,
        center_y DOUBLE,
        size DOUBLE,
        roll DOUBLE,
        yaw DOUBLE,
        quality DOUBLE,
        blur DOUBLE,
        print FLOAT[],
        ${ATTRIBUTE_COLUMNS.map((column) => `${column} INTEGER`).join(',\n        ')}
    `,
    columns: PHOTO_FACES_COLUMNS,
    toRecord: (face: PhotoFace) => ({
        source: face.source,
        uuid: face.uuid,
        asset: face.asset,
        person_key: face.personKey,
        person: face.person,
        key_face: face.keyFace,
        center_x: face.centerX,
        center_y: face.centerY,
        size: face.size,
        roll: face.roll,
        yaw: face.yaw,
        quality: face.quality,
        blur: face.blur,
        // Five decimals of a unit vector's parts are plenty, and keep the
        // staged JSON a third of the size.
        print: face.print ? Array.from(face.print, (x) => Math.round(x * 1e5) / 1e5) : null,
        ...Object.fromEntries(
            FACE_ATTRIBUTES.map(({ id }) => [`attr_${id}`, face.attributes[id] ?? null])
        ),
    }),
    dedupeSql: photoFacesDedupeSql,
};

/** Insert faces, appending like {@link insertPhotos}. */
export async function insertPhotoFaces(faces: PhotoFace[]): Promise<void> {
    await insertStaged(PHOTO_FACES_TABLE, faces);
}
