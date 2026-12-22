import { FACE_ATTRIBUTES, PHOTO_SCORES, type PhotoFace, type PhotoRow } from '#lib/types/photos.ts';
import { defineTable } from './table';

/**
 * Photos, keyed by the library's own id: it survives edits, moves between albums
 * and a second drop of the same library. Every score Photos computes has its
 * column, `score_<id>`.
 */
export const PHOTOS_TABLE = defineTable<PhotoRow>()({
    table: 'photos',
    key: ['source', 'uuid'],
    columns: {
        source: 'VARCHAR',
        uuid: 'VARCHAR',
        timestamp: 'TIMESTAMP',
        date: 'DATE',
        utc_offset_min: ['INTEGER', (photo) => photo.utcOffsetMinutes],
        kind: 'VARCHAR',
        subtype: 'VARCHAR',
        filename: 'VARCHAR',
        width: 'INTEGER',
        height: 'INTEGER',
        lat: 'DOUBLE',
        lon: 'DOUBLE',
        favorite: 'BOOLEAN',
        selfie: 'BOOLEAN',
        portrait: 'BOOLEAN',
        burst: 'BOOLEAN',
        burst_frames: 'INTEGER',
        orientation: 'INTEGER',
        edited: 'BOOLEAN',
        duration_s: ['DOUBLE', (photo) => photo.durationSeconds],
        camera_make: 'VARCHAR',
        camera_model: 'VARCHAR',
        lens: 'VARCHAR',
        imported_by_app: 'VARCHAR',
        imported_by_name: 'VARCHAR',
        imported_by: 'INTEGER',
        views: 'INTEGER',
        plays: 'INTEGER',
        shares: 'INTEGER',
        faces: 'INTEGER',
        people: 'VARCHAR[]',
        ...Object.fromEntries(
            PHOTO_SCORES.map(({ id }) => [
                `score_${id}`,
                ['DOUBLE', (photo: PhotoRow) => photo.scores[id] ?? null] as const,
            ])
        ),
    },
});

/**
 * The faces in the photos, beside the `photos` table rather than in it: a photo
 * can hold a dozen, and each carries where it sits and what Photos guessed
 * about it, one column per guess, `attr_<id>`.
 */
export const PHOTO_FACES_TABLE = defineTable<PhotoFace>()({
    table: 'photo_faces',
    key: ['source', 'uuid'],
    columns: {
        source: 'VARCHAR',
        uuid: 'VARCHAR',
        asset: 'VARCHAR',
        person_key: 'VARCHAR',
        person: 'VARCHAR',
        key_face: 'BOOLEAN',
        center_x: 'DOUBLE',
        center_y: 'DOUBLE',
        size: 'DOUBLE',
        roll: 'DOUBLE',
        yaw: 'DOUBLE',
        quality: 'DOUBLE',
        blur: 'DOUBLE',
        // Five decimals of a unit vector's parts are plenty, and keep the staged
        // JSON a third of the size.
        print: [
            'FLOAT[]',
            ({ print }) => (print ? Array.from(print, (x) => Math.round(x * 1e5) / 1e5) : null),
        ],
        ...Object.fromEntries(
            FACE_ATTRIBUTES.map(({ id }) => [
                `attr_${id}`,
                ['INTEGER', (face: PhotoFace) => face.attributes[id] ?? null] as const,
            ])
        ),
    },
});
