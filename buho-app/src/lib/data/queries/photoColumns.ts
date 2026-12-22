import { tableExists, validateIdentifier } from '#lib/data/db/index.ts';
import {
    FACE_ATTRIBUTES,
    PHOTO_SCORES,
    type FaceAttributeId,
    type PhotoScoreId,
} from '#lib/types/photos.ts';

/**
 * The score and attribute columns of the photo tables, one per id.
 *
 * They are only ever spliced in from the lists in `types/photos.ts`, each
 * checked by `validateIdentifier` on the way.
 */

/** A score's column, for an id the caller may have taken from a select. */
export function scoreColumn(id: PhotoScoreId): string {
    if (!PHOTO_SCORES.some((score) => score.id === id)) throw new Error(`Unknown score "${id}"`);
    const column = `score_${id}`;
    validateIdentifier(column, 'column');
    return column;
}

export function attributeColumn(id: FaceAttributeId): string {
    if (!FACE_ATTRIBUTES.some((a) => a.id === id)) throw new Error(`Unknown attribute "${id}"`);
    const column = `attr_${id}`;
    validateIdentifier(column, 'column');
    return column;
}

/** Several values as one list, which {@link byId} names again. */
export const listSql = (values: string[]) => `[${values.join(', ')}]`;

/** The values of a list, under the ids they were asked for by; NULLs left out. */
export function byId<Id extends string>(
    ids: readonly Id[],
    values: (number | null)[]
): Partial<Record<Id, number>> {
    const named: Partial<Record<Id, number>> = {};
    ids.forEach((id, i) => {
        const value = values[i];
        if (value !== null) named[id] = value;
    });
    return named;
}

/** `photo_faces` only exists once a library with faces was dropped. */
export const hasFaces = () => tableExists('photo_faces');
