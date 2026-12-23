import { PHOTO_SCORES, type PhotoScoreId } from '#lib/types/photos.ts';
import { categoricalColor, otherColor } from '#lib/utils/dimensionColors.ts';

/**
 * Photos' 27 scores, sorted into the families the scores page shows them in,
 * and the words to say which picture a score ranks first.
 *
 * Apple names the scores and explains none. The families are ours: what the
 * names say each one looks at. A flaw counts what is wrong with a picture, so
 * its first-ranked picture is the worst at it, not the best.
 */

export interface ScoreFamily {
    id: string;
    label: string;
    scores: PhotoScoreId[];
    /** Its hue: a slot of the categorical palette, or null for the neutral. */
    slot: number | null;
    /** Higher means more of a defect. */
    flaw?: true;
}

/** A family's colour in the current theme (read inside a `$derived` to follow it). */
export const familyColor = (family: ScoreFamily): string =>
    family.slot == null ? otherColor() : categoricalColor(family.slot);

export const SCORE_FAMILIES: ScoreFamily[] = [
    {
        id: 'verdict',
        label: 'Apple’s verdict',
        slot: 6,
        scores: [
            'overall',
            'curation',
            'promotion',
            'highlight_visibility',
            'behavioral',
            'interaction',
        ],
    },
    {
        id: 'composition',
        label: 'Composition',
        slot: 2,
        scores: [
            'pleasant_composition',
            'well_framed_subject',
            'pleasant_camera_tilt',
            'pleasant_perspective',
            'pleasant_symmetry',
            'pleasant_pattern',
            'immersiveness',
        ],
    },
    {
        id: 'light',
        label: 'Light and colour',
        slot: 3,
        scores: [
            'pleasant_lighting',
            'harmonious_color',
            'lively_color',
            'pleasant_reflection',
            'pleasant_post_processing',
            'low_light',
        ],
    },
    {
        id: 'subject',
        label: 'Subject and moment',
        slot: 4,
        scores: [
            'interesting_subject',
            'well_chosen_subject',
            'sharply_focused_subject',
            'tastefully_blurred',
            'well_timed_shot',
        ],
    },
    {
        id: 'flaws',
        label: 'Flaws',
        slot: 7,
        scores: ['failure', 'noise', 'intrusive_object_presence'],
        flaw: true,
    },
];

const LABELS = new Map<string, string>(PHOTO_SCORES.map(({ id, label }) => [id, label]));

export const scoreLabel = (id: PhotoScoreId): string => LABELS.get(id) ?? id;

export const isFlaw = (id: PhotoScoreId): boolean =>
    SCORE_FAMILIES.some((family) => family.flaw && family.scores.includes(id));

/**
 * "Top 3%" or "Bottom 12%": where a picture stands among the library's, from
 * the share of pictures scoring below it.
 */
export function standing(below: number): string {
    const top = Math.max(1, Math.round((1 - below) * 100));
    const bottom = Math.max(1, Math.round(below * 100));
    return below >= 0.5 ? `Top ${top}%` : `Bottom ${bottom}%`;
}

/** How many photos are stored, from an inventory — the pages read again when it changes. */
export function storedPhotos(
    inventory: { holdings: { module: string; rows: number }[] }[]
): number {
    return inventory
        .flatMap((source) => source.holdings)
        .filter((holding) => holding.module === 'photos')
        .reduce((total, holding) => total + holding.rows, 0);
}
