import { PHOTO_SCORES, type PhotoRow } from '#lib/types/photos.ts';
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
    'hidden',
    'selfie',
    'portrait',
    'burst',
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
        hidden BOOLEAN,
        selfie BOOLEAN,
        portrait BOOLEAN,
        burst BOOLEAN,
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
        hidden: row.hidden,
        selfie: row.selfie,
        portrait: row.portrait,
        burst: row.burst,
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
