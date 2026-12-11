import type { FaceAttributeId } from '#lib/types/photos.ts';

/**
 * Where to crop a face out of a picture's preview.
 *
 * Photos measures a face as fractions of the picture as it shows it, with the
 * origin at the bottom left (Core Image's), and its diameter as a fraction of
 * the picture's longer side — osxphotos maps the same numbers onto the
 * unrotated original, which is why it has to undo the orientation; a preview
 * is already turned the right way up, so only the vertical axis flips.
 */

export interface FaceGeometry {
    centerX: number;
    centerY: number;
    size: number;
}

export interface Crop {
    x: number;
    y: number;
    side: number;
}

/**
 * The square around a face in an image `width` × `height` pixels, with room
 * around it (`margin` times the face's diameter), kept inside the image.
 */
export function faceCrop(face: FaceGeometry, width: number, height: number, margin = 1.8): Crop {
    const cx = face.centerX * width;
    const cy = (1 - face.centerY) * height;
    const diameter = face.size * Math.max(width, height);
    const side = Math.max(1, Math.min(diameter * margin, width, height));
    const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
    return {
        x: clamp(cx - side / 2, width - side),
        y: clamp(cy - side / 2, height - side),
        side,
    };
}

/** Up to two initials, for a person whose face cannot be shown. */
export function initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
    return letters.map((part) => [...part][0]?.toUpperCase() ?? '').join('');
}

/** What each of Photos' guesses is about. The codes themselves stay unlabelled: Apple documents none. */
export const ATTRIBUTE_LABELS: Record<FaceAttributeId, string> = {
    age: 'Age',
    gender: 'Gender',
    ethnicity: 'Ethnicity',
    skin_tone: 'Skin tone',
    hair_color: 'Hair colour',
    hair_type: 'Hair type',
    bald: 'Baldness',
    facial_hair: 'Facial hair',
    glasses: 'Glasses',
    eye_makeup: 'Eye make-up',
    lip_makeup: 'Lip make-up',
    headgear: 'Headwear',
    expression: 'Expression',
    smile: 'Smile',
    has_smile: 'Smiling',
    eyes: 'Eyes',
    gaze: 'Gaze',
    pose: 'Pose',
    left_eye_closed: 'Left eye closed',
    right_eye_closed: 'Right eye closed',
    // Apple's column says mask, but it fires on any face partly covered — a
    // hand, a scarf, someone in front — a quarter of the faces before 2020.
    face_mask: 'Face covered',
};

/**
 * Words for the codes, where they are known. Apple names none of them: these
 * come from forensic work on Photos (mac4n6, 2020: age, gender, glasses,
 * facial hair) and from libraries themselves — faces coded eyes 1 are exactly
 * those flagged eyes-closed, 91% of those flagged smiling are smile 2, and
 * beards and stubble go almost only with gender 1. A code not listed stays a
 * number. The flags are yes or no.
 */
const CODE_LABELS: Partial<Record<FaceAttributeId, Record<number, string>>> = {
    age: {
        1: 'Baby or toddler',
        2: 'Baby or toddler',
        3: 'Child or young adult',
        4: 'Young adult or adult',
        5: 'Adult',
    },
    gender: { 1: 'Male', 2: 'Female' },
    glasses: { 1: 'Glasses', 2: 'Sunglasses', 3: 'No glasses' },
    facial_hair: { 1: 'None', 2: 'Beard or moustache', 3: 'Goatee', 5: 'Stubble' },
    smile: { 1: 'Not smiling', 2: 'Smiling' },
    eyes: { 1: 'Closed', 2: 'Open' },
    has_smile: { 0: 'No', 1: 'Yes' },
    left_eye_closed: { 0: 'No', 1: 'Yes' },
    right_eye_closed: { 0: 'No', 1: 'Yes' },
    face_mask: { 0: 'No', 1: 'Yes' },
};

/** The word for a code, or null where nobody knows it. */
export function codeLabel(attribute: FaceAttributeId, code: number | string): string | null {
    return CODE_LABELS[attribute]?.[Number(code)] ?? null;
}

/** What to show for a code: its word when known, else "Code 3". */
export function codeText(attribute: FaceAttributeId, code: number | string): string {
    return codeLabel(attribute, code) ?? `Code ${code}`;
}
