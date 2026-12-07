/**
 * The photos module: one row per photo or video in a library.
 *
 * Apple Photos is the only source so far. What it knows beyond the file's own
 * metadata — who is in the picture, and how its on-device models scored it —
 * lives in the library's database, not in the images, which is why the
 * library itself is what gets dropped rather than an export of its pictures.
 */

/** The kinds of shot Photos tells apart, from `ZKINDSUBTYPE`. */
export type PhotoSubtype =
    'panorama' | 'live' | 'screenshot' | 'slow-mo' | 'time-lapse' | 'screen-recording';

/**
 * The scores Photos computes for every picture, in the order its columns are
 * read. `column` is the name in `Photos.sqlite`; where it lives (the asset
 * itself or its computed attributes) is looked up in the file, since it has
 * moved between versions.
 *
 * Apple documents none of them. The names are its own, as osxphotos reads
 * them. The four on the asset run from 0 to 1; most of the computed ones are
 * signed, from -1 to 1, and some never rise above 0 (failure, noise,
 * intrusive object) — a negative score is the usual case, not an error.
 * A macOS 27 library no longer has the behavioural and interaction scores.
 */
export const PHOTO_SCORES = [
    { id: 'overall', column: 'ZOVERALLAESTHETICSCORE', label: 'Overall' },
    { id: 'curation', column: 'ZCURATIONSCORE', label: 'Curation' },
    { id: 'promotion', column: 'ZPROMOTIONSCORE', label: 'Promotion' },
    { id: 'highlight_visibility', column: 'ZHIGHLIGHTVISIBILITYSCORE', label: 'Highlight' },
    { id: 'behavioral', column: 'ZBEHAVIORALSCORE', label: 'Behavioural' },
    { id: 'failure', column: 'ZFAILURESCORE', label: 'Failure' },
    { id: 'harmonious_color', column: 'ZHARMONIOUSCOLORSCORE', label: 'Harmonious colour' },
    { id: 'immersiveness', column: 'ZIMMERSIVENESSSCORE', label: 'Immersiveness' },
    { id: 'interaction', column: 'ZINTERACTIONSCORE', label: 'Interaction' },
    { id: 'interesting_subject', column: 'ZINTERESTINGSUBJECTSCORE', label: 'Interesting subject' },
    {
        id: 'intrusive_object_presence',
        column: 'ZINTRUSIVEOBJECTPRESENCESCORE',
        label: 'Intrusive object',
    },
    { id: 'lively_color', column: 'ZLIVELYCOLORSCORE', label: 'Lively colour' },
    { id: 'low_light', column: 'ZLOWLIGHT', label: 'Low light' },
    { id: 'noise', column: 'ZNOISESCORE', label: 'Noise' },
    { id: 'pleasant_camera_tilt', column: 'ZPLEASANTCAMERATILTSCORE', label: 'Camera tilt' },
    { id: 'pleasant_composition', column: 'ZPLEASANTCOMPOSITIONSCORE', label: 'Composition' },
    { id: 'pleasant_lighting', column: 'ZPLEASANTLIGHTINGSCORE', label: 'Lighting' },
    { id: 'pleasant_pattern', column: 'ZPLEASANTPATTERNSCORE', label: 'Pattern' },
    { id: 'pleasant_perspective', column: 'ZPLEASANTPERSPECTIVESCORE', label: 'Perspective' },
    {
        id: 'pleasant_post_processing',
        column: 'ZPLEASANTPOSTPROCESSINGSCORE',
        label: 'Post-processing',
    },
    { id: 'pleasant_reflection', column: 'ZPLEASANTREFLECTIONSSCORE', label: 'Reflection' },
    { id: 'pleasant_symmetry', column: 'ZPLEASANTSYMMETRYSCORE', label: 'Symmetry' },
    {
        id: 'sharply_focused_subject',
        column: 'ZSHARPLYFOCUSEDSUBJECTSCORE',
        label: 'Sharp subject',
    },
    { id: 'tastefully_blurred', column: 'ZTASTEFULLYBLURREDSCORE', label: 'Tasteful blur' },
    { id: 'well_chosen_subject', column: 'ZWELLCHOSENSUBJECTSCORE', label: 'Well-chosen subject' },
    { id: 'well_framed_subject', column: 'ZWELLFRAMEDSUBJECTSCORE', label: 'Well-framed subject' },
    { id: 'well_timed_shot', column: 'ZWELLTIMEDSHOTSCORE', label: 'Well-timed shot' },
] as const;

export type PhotoScoreId = (typeof PHOTO_SCORES)[number]['id'];

/** One photo or video, as the photos table stores it. */
export interface PhotoRow {
    /** Catalog id of the library it came from, e.g. `apple-photos`. */
    source: string;
    /** The library's own id for the asset — stable across re-imports. */
    uuid: string;
    /** Local wall-clock "YYYY-MM-DD HH:MM:SS" at the place it was taken. */
    timestamp: string;
    /** Local day "YYYY-MM-DD". */
    date: string;
    /** Offset from UTC where it was taken, when the library recorded one. */
    utcOffsetMinutes: number | null;
    kind: 'photo' | 'video';
    subtype: PhotoSubtype | null;
    /** The name the file had when it was imported, e.g. `IMG_0042.HEIC`. */
    filename: string | null;
    width: number | null;
    height: number | null;
    lat: number | null;
    lon: number | null;
    favorite: boolean;
    hidden: boolean;
    /** Taken with the front camera. */
    selfie: boolean;
    /** Carries depth data — Portrait mode. */
    portrait: boolean;
    /** The kept frame of a burst. */
    burst: boolean;
    /** People's faces Photos detected, named or not — not pets'. */
    faces: number;
    /** The names given to those faces, without repeats. */
    people: string[];
    /** Missing where this version of Photos does not compute that score. */
    scores: Partial<Record<PhotoScoreId, number | null>>;
}
