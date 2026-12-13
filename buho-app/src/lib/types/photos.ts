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
    /** Taken with the front camera. */
    selfie: boolean;
    /** Carries depth data — Portrait mode. */
    portrait: boolean;
    /** The kept frame of a burst. */
    burst: boolean;
    /** Frames shot in its burst, the kept one included; null outside a burst. */
    burstFrames: number | null;
    /** EXIF orientation of the original (1–8), which face boxes are measured in. */
    orientation: number | null;
    /** Edited in Photos (or another app) since it was taken. */
    edited: boolean;
    /** A video's length, in seconds. */
    durationSeconds: number | null;
    /** The device that took it, from the file's EXIF, e.g. `Apple` / `iPhone 12`. */
    cameraMake: string | null;
    cameraModel: string | null;
    lens: string | null;
    /**
     * The app that put it in the library — the Camera, a screenshot, WhatsApp,
     * Safari… Photos 7+ keeps its bundle id and its name as shown then.
     */
    importedByApp: string | null;
    importedByName: string | null;
    /**
     * How it came in, as Photos codes it (`ZIMPORTEDBY`), kept for the
     * pictures older than the app's name. Undocumented; on a real library 1
     * and 2 are the Camera (back and front), 3 another app saving a picture.
     */
    importedBy: number | null;
    /** How often it was opened, played and shared, where Photos keeps count. */
    views: number | null;
    plays: number | null;
    shares: number | null;
    /** People's faces Photos detected, named or not — not pets'. */
    faces: number;
    /** The names given to those faces, without repeats. */
    people: string[];
    /** Missing where this version of Photos does not compute that score. */
    scores: Partial<Record<PhotoScoreId, number | null>>;
}

/**
 * What Photos guesses about each face it detects, without saying so anywhere
 * in its interface: one estimate per face, not per person, so the same person
 * gets as many guesses as photos. `column` is `ZDETECTEDFACE`'s; each holds a
 * small integer code that Apple documents nowhere, read where the column
 * exists and decoded (or not) by whoever shows it.
 *
 * In the codes, 0 is "not guessed": the faces Photos never analysed (a third
 * of a real library's) hold 0 in every one. The flags are yes/no instead, and
 * only mean something on a face Photos analysed.
 */
export const FACE_ATTRIBUTES = [
    { id: 'age', column: 'ZAGETYPE' },
    { id: 'gender', column: 'ZGENDERTYPE' },
    { id: 'ethnicity', column: 'ZETHNICITYTYPE' },
    { id: 'skin_tone', column: 'ZSKINTONETYPE' },
    { id: 'hair_color', column: 'ZHAIRCOLORTYPE' },
    { id: 'hair_type', column: 'ZHAIRTYPE' },
    { id: 'bald', column: 'ZBALDTYPE' },
    { id: 'facial_hair', column: 'ZFACIALHAIRTYPE' },
    { id: 'glasses', column: 'ZGLASSESTYPE' },
    { id: 'eye_makeup', column: 'ZEYEMAKEUPTYPE' },
    { id: 'lip_makeup', column: 'ZLIPMAKEUPTYPE' },
    { id: 'headgear', column: 'ZHEADGEARTYPE' },
    { id: 'expression', column: 'ZFACEEXPRESSIONTYPE' },
    { id: 'smile', column: 'ZSMILETYPE' },
    { id: 'eyes', column: 'ZEYESSTATE' },
    { id: 'gaze', column: 'ZGAZETYPE' },
    { id: 'pose', column: 'ZPOSETYPE' },
    { id: 'has_smile', column: 'ZHASSMILE', flag: true },
    { id: 'left_eye_closed', column: 'ZISLEFTEYECLOSED', flag: true },
    { id: 'right_eye_closed', column: 'ZISRIGHTEYECLOSED', flag: true },
    /** Named for masks, set for any face partly covered. */
    { id: 'face_mask', column: 'ZHASFACEMASK', flag: true },
] as const;

export type FaceAttributeId = (typeof FACE_ATTRIBUTES)[number]['id'];

/** One person's face in one photo, as the photo_faces table stores it. */
export interface PhotoFace {
    source: string;
    /** The library's id for the face. */
    uuid: string;
    /** The photo it is in — `PhotoRow.uuid`. */
    asset: string;
    /** The person Photos grouped it under, named or not; null if none yet. */
    personKey: string | null;
    /** That person's name, when someone gave one. */
    person: string | null;
    /** The face Photos shows for its person. */
    keyFace: boolean;
    /**
     * Where the face is, as fractions of the original in Photos' own frame
     * (origin bottom-left, before `orientation`), and its diameter as a
     * fraction of the longer side.
     */
    centerX: number | null;
    centerY: number | null;
    size: number | null;
    /**
     * How far the head is tilted in the picture (`ZROLL`) and turned away
     * from the camera (`ZPOSEYAW`), in radians, where Photos measured them:
     * enough to level faces cropped side by side, which a newer library does
     * without the eye positions older ones kept.
     */
    roll: number | null;
    yaw: number | null;
    /**
     * Photos' own measures of the face as captured, from 0 to 1, where it
     * took them: how good a capture of a face it is (`ZQUALITY`), and how
     * blurred (`ZBLURSCORE`). Apple explains neither.
     */
    quality: number | null;
    blur: number | null;
    /**
     * The faceprint: the 128 numbers Photos' face model turned the face into,
     * a unit vector; faces that look alike point the same way. Null where
     * Photos keeps none, or keeps one in a layout not read yet.
     */
    print: Float32Array | null;
    /** Photos' guesses, by attribute, as the raw codes it stores. */
    attributes: Partial<Record<FaceAttributeId, number>>;
}

/** What reading one library yields. */
export interface PhotoLibrary {
    photos: PhotoRow[];
    faces: PhotoFace[];
}
