import type { Activity } from './agenda';
import type { LifeDay, LifeOptions } from './life';
import type { FaceAttributeId, PhotoFace, PhotoRow, PhotoScoreId } from '#lib/types/photos.ts';
import { localDate, localTimestamp } from '#lib/utils/dates.ts';
import { buildAgenda, type Agenda } from './agenda';
import { atMinute, summer } from './life';
import { Random } from './random';

/**
 * The photo library of the demo person: what Photos.sqlite would hold about the
 * pictures taken along the same life as the other samples. The trip that draws a
 * line on the map fills a week here, a night out ends in blurred pictures of
 * friends, and Christmas is at the parents'.
 *
 * Rows rather than a database file: writing SQLite for the parser to read back
 * would take a library of its own. The pictures are drawn when they are looked at
 * (`pictures.ts`), from the {@link Scene} each row comes with.
 */

/** What a picture is of. */
export type SceneKind =
    | 'sea'
    | 'mountain'
    | 'city'
    | 'park'
    | 'forest'
    | 'museum'
    | 'table'
    | 'night'
    | 'room'
    | 'screen';

/** How somebody is drawn. */
export interface Look {
    skin: string;
    hair: string;
    cut: 'short' | 'long' | 'curly' | 'bun' | 'none';
    glasses: boolean;
    beard: boolean;
    clothes: string;
}

export interface SceneFace {
    look: Look;
    /** As the row says it: fractions of the picture, from its bottom left. */
    x: number;
    y: number;
    size: number;
    roll: number;
    smiling: boolean;
}

/** Everything it takes to draw a picture. */
export interface Scene {
    kind: SceneKind;
    /** Hour of the day, for the light. */
    hour: number;
    /** Seeds what is left to chance in the drawing. */
    seed: number;
    width: number;
    height: number;
    faces: SceneFace[];
    /** 0 sharp, 1 lost. */
    blur: number;
}

export interface DemoLibrary {
    photos: PhotoRow[];
    faces: PhotoFace[];
    /** By the picture's uuid. */
    scenes: Map<string, Scene>;
}

/** Somebody in the pictures: a name out of the sample's conversations, a look, and Photos' guesses. */
interface Sitter {
    name: string | null;
    look: Look;
    codes: Partial<Record<FaceAttributeId, number>>;
    /** How often they are around, against the others. */
    weight: number;
    /** Only seen in the first or the second half of the life. */
    phase?: 'A' | 'B';
}

/**
 * The codes Apple gives no meaning to — ethnicity, skin tone, hair — are numbers
 * drawn at random here, and say nothing of the names beside them.
 */
const CAST: Sitter[] = [
    {
        name: 'Alex Moreau',
        look: {
            skin: '#e8b996',
            hair: '#4a3222',
            cut: 'short',
            glasses: false,
            beard: false,
            clothes: '#3d5a80',
        },
        codes: { age: 4, gender: 1, facial_hair: 5, glasses: 3 },
        weight: 5,
    },
    {
        name: 'Camille Berger',
        look: {
            skin: '#f0c9a8',
            hair: '#8a4b23',
            cut: 'long',
            glasses: false,
            beard: false,
            clothes: '#c8553d',
        },
        codes: { age: 4, gender: 2, facial_hair: 1, glasses: 3 },
        weight: 8,
    },
    {
        name: 'Nadia Fournier',
        look: {
            skin: '#c98d62',
            hair: '#1f1a17',
            cut: 'curly',
            glasses: true,
            beard: false,
            clothes: '#588157',
        },
        codes: { age: 4, gender: 2, facial_hair: 1, glasses: 1 },
        weight: 4,
    },
    {
        name: 'Tom Vasquez',
        look: {
            skin: '#d9a47a',
            hair: '#2b211b',
            cut: 'short',
            glasses: false,
            beard: true,
            clothes: '#283d3b',
        },
        codes: { age: 5, gender: 1, facial_hair: 2, glasses: 3 },
        weight: 4,
    },
    {
        name: 'Léa Marchand',
        look: {
            skin: '#f3d3b8',
            hair: '#d8a657',
            cut: 'bun',
            glasses: false,
            beard: false,
            clothes: '#7b6d8d',
        },
        codes: { age: 4, gender: 2, facial_hair: 1, glasses: 3 },
        weight: 2.5,
        phase: 'A',
    },
    {
        name: 'Youssef Karim',
        look: {
            skin: '#b97f56',
            hair: '#17120f',
            cut: 'curly',
            glasses: true,
            beard: true,
            clothes: '#e09f3e',
        },
        codes: { age: 4, gender: 1, facial_hair: 2, glasses: 1 },
        weight: 2.5,
        phase: 'B',
    },
    {
        name: 'Ingrid Solberg',
        look: {
            skin: '#f6dcc6',
            hair: '#e6cf9c',
            cut: 'long',
            glasses: false,
            beard: false,
            clothes: '#5b8e7d',
        },
        codes: { age: 5, gender: 2, facial_hair: 1, glasses: 3 },
        weight: 1.6,
        phase: 'B',
    },
    {
        name: 'Marco Fenn',
        look: {
            skin: '#e2b48c',
            hair: '#5a5a5a',
            cut: 'none',
            glasses: false,
            beard: true,
            clothes: '#9c6644',
        },
        codes: { age: 5, gender: 1, facial_hair: 3, glasses: 3, bald: 2 },
        weight: 1.4,
    },
    // Met every other weekend, and never given a name.
    {
        name: null,
        look: {
            skin: '#a86f4a',
            hair: '#241b16',
            cut: 'short',
            glasses: true,
            beard: false,
            clothes: '#4f6d7a',
        },
        codes: { age: 4, gender: 1, facial_hair: 1, glasses: 1 },
        weight: 0.9,
    },
];

const PARENTS: Sitter[] = [
    {
        name: 'Mum',
        look: {
            skin: '#ecc3a2',
            hair: '#a9a39b',
            cut: 'bun',
            glasses: true,
            beard: false,
            clothes: '#6d597a',
        },
        codes: { age: 5, gender: 2, facial_hair: 1, glasses: 1 },
        weight: 1,
    },
    {
        name: 'Dad',
        look: {
            skin: '#e3b590',
            hair: '#cfcac2',
            cut: 'short',
            glasses: true,
            beard: false,
            clothes: '#355070',
        },
        codes: { age: 5, gender: 1, facial_hair: 5, glasses: 1 },
        weight: 1,
    },
];

const SKINS = ['#f3d3b8', '#e2b48c', '#c98d62', '#a86f4a', '#7d5238'];
const HAIRS = ['#1f1a17', '#4a3222', '#8a4b23', '#d8a657', '#a9a39b'];
const CLOTHES = ['#3d5a80', '#c8553d', '#588157', '#7b6d8d', '#e09f3e'];
const CUTS: Look['cut'][] = ['short', 'long', 'curly', 'bun', 'none'];

/** What an hour of each thing leaves in the library. */
const PER_HOUR: Partial<Record<Activity, number>> = {
    sight: 7,
    museum: 4,
    friends: 2.6,
    park: 2,
    bar: 1.8,
    market: 1.4,
    lunch: 0.35,
    home: 0.07,
    work: 0.05,
    cinema: 0.05,
};

/** How likely a picture of it is one of people. */
const PEOPLED: Partial<Record<Activity, number>> = {
    friends: 0.7,
    bar: 0.65,
    park: 0.4,
    sight: 0.28,
    home: 0.3,
    lunch: 0.2,
};

const TRIP_SCENES: Record<string, SceneKind[]> = {
    marseille: ['sea', 'city', 'sea', 'table'],
    rome: ['city', 'museum', 'city', 'table'],
    barcelona: ['city', 'sea', 'city', 'table'],
    biarritz: ['sea', 'sea', 'city', 'table'],
    quiberon: ['sea', 'sea', 'park', 'table'],
    annecy: ['mountain', 'mountain', 'forest', 'table'],
};

function sceneOf(activity: Activity, day: LifeDay, random: Random): SceneKind {
    if (activity === 'sight' || (day.trip && activity === 'park')) {
        return random.pick(TRIP_SCENES[day.trip?.city ?? 'rome']);
    }
    if (activity === 'museum') return 'museum';
    if (activity === 'bar') return 'night';
    if (activity === 'friends' || activity === 'lunch') return random.bool(0.5) ? 'table' : 'room';
    if (activity === 'park') return day.outings.includes('hike') ? 'forest' : 'park';
    if (activity === 'market') return 'city';
    return 'room';
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const unit = (value: number) => clamp(value, 0, 1);

function uuidOf(random: Random): string {
    const hex = (length: number) =>
        Array.from({ length }, () => random.int(0, 15).toString(16).toUpperCase()).join('');
    return [8, 4, 4, 4, 12].map(hex).join('-');
}

/** A direction in the 128 dimensions of a faceprint. */
function direction(random: Random): Float64Array {
    const vector = Float64Array.from({ length: 128 }, () => random.normal());
    const norm = Math.hypot(...vector);
    return vector.map((x) => x / norm);
}

/** A face's print: its person's, a little off, as two pictures of one face are. */
function printNear(centre: Float64Array, spread: number, random: Random): Float32Array {
    const away = direction(random);
    const print = Float32Array.from(centre, (x, i) => x + spread * away[i]);
    const norm = Math.hypot(...print);
    return print.map((x) => x / norm);
}

/**
 * The 27 scores, out of how good the picture is and what is in it. Most of them
 * are signed and sit a little under zero, and the flaws never rise above it.
 */
function scoresOf(
    quality: number,
    scene: Pick<Scene, 'kind' | 'hour' | 'blur' | 'faces'>,
    random: Random
): Partial<Record<PhotoScoreId, number>> {
    const { kind, hour, blur, faces } = scene;
    const outside = kind === 'sea' || kind === 'mountain' || kind === 'forest' || kind === 'park';
    const golden = outside && (hour > 18.5 || hour < 8.5) ? 0.35 : 0;
    const dark = kind === 'night' ? 0.8 : kind === 'room' ? 0.35 : 0.05;
    const signed = (lean: number, spread = 0.18) =>
        clamp(-0.05 + 0.13 * quality + lean + random.normal(0, spread), -1, 1);
    const flaw = (amount: number) => -unit(Math.abs(random.normal(0, 0.06)) + amount);
    const share = (lean: number) =>
        unit(1 / (1 + Math.exp(-(quality * 0.9 + lean + random.normal(0, 0.35)))));

    const overall = share(-0.1 + golden - blur);
    return {
        overall,
        curation: unit(0.35 + overall * 0.45 + random.normal(0, 0.08)),
        promotion: unit(overall * 0.7 + (faces.length ? 0.12 : 0) + random.normal(0, 0.1)),
        highlight_visibility: unit(overall * 0.6 + random.normal(0.05, 0.12)),
        behavioral: unit(random.normal(0.2 + (faces.length ? 0.15 : 0), 0.12)),
        interaction: unit(Math.abs(random.normal(0, 0.12))),
        failure: flaw(blur * 0.5),
        noise: flaw(dark * 0.25),
        intrusive_object_presence: flaw(random.bool(0.08) ? 0.4 : 0),
        harmonious_color: signed(outside ? 0.12 : 0),
        lively_color: signed(kind === 'city' || golden ? 0.15 : -0.05),
        low_light: unit(dark + random.normal(0, 0.1)),
        immersiveness: signed(outside ? 0.2 : -0.1),
        interesting_subject: signed(kind === 'museum' ? 0.2 : 0),
        pleasant_camera_tilt: signed(0, 0.1),
        pleasant_composition: signed(0.05),
        pleasant_lighting: signed(golden - dark * 0.2),
        pleasant_pattern: signed(kind === 'museum' || kind === 'city' ? 0.12 : -0.05),
        pleasant_perspective: signed(kind === 'city' ? 0.15 : 0),
        pleasant_post_processing: signed(-0.05, 0.08),
        pleasant_reflection: signed(kind === 'sea' ? 0.18 : -0.08, 0.1),
        pleasant_symmetry: signed(kind === 'museum' ? 0.15 : -0.02),
        sharply_focused_subject: signed(0.1 - blur * 0.6),
        tastefully_blurred: signed(faces.length === 1 ? 0.2 : -0.08),
        well_chosen_subject: signed(faces.length ? 0.12 : 0),
        well_framed_subject: signed(faces.length ? 0.1 : 0),
        well_timed_shot: signed(faces.length ? 0.08 : -0.02),
    };
}

export function generatePhotos(options: LifeOptions & { agenda?: Agenda } = {}): DemoLibrary {
    const { agenda = buildAgenda(options) } = options;
    const random = new Random((options.seed ?? 20261122) + 11);
    const { days, origin } = agenda;
    const photos: PhotoRow[] = [];
    const faces: PhotoFace[] = [];
    const scenes = new Map<string, Scene>();
    // A few traits everybody has more or less of, which is what makes two friends
    // look alike, and a son's face in his parents'.
    const traits = [direction(random), direction(random), direction(random)];
    const alex = direction(random);
    const printOf = (sitter: Sitter): Float64Array => {
        const own = sitter === CAST[0] ? alex : direction(random);
        const kin = PARENTS.includes(sitter) ? 0.6 : 0;
        const has = traits.map(() => random.normal(0, 0.7));
        return own.map(
            (x, i) =>
                x + kin * alex[i] + traits.reduce((sum, trait, k) => sum + has[k] * trait[i], 0)
        );
    };
    const people = new Map(
        [...CAST, ...PARENTS].map((sitter) => [
            sitter,
            {
                key: uuidOf(random),
                print: printOf(sitter),
                // What Photos makes of the face, in codes only it could explain.
                codes: {
                    ethnicity: random.int(1, 5),
                    skin_tone: random.int(1, 6),
                    hair_color: random.int(1, 5),
                    hair_type: random.int(1, 5),
                    ...sitter.codes,
                } as Partial<Record<FaceAttributeId, number>>,
            },
        ])
    );
    let number = 1000;

    /** Somebody walking past, whose face comes up once. */
    const stranger = (): Sitter => ({
        name: null,
        look: {
            skin: random.pick(SKINS),
            hair: random.pick(HAIRS),
            cut: random.pick(CUTS),
            glasses: random.bool(0.2),
            beard: random.bool(0.2),
            clothes: random.pick(CLOTHES),
        },
        codes: { age: random.int(3, 5), gender: random.int(1, 2) },
        weight: 1,
    });

    /** Who is around, for a picture of people. */
    const gather = (day: LifeDay, count: number): Sitter[] => {
        const pool = (day.trip?.city === 'annecy' ? [...PARENTS, CAST[0], CAST[1]] : CAST).filter(
            ({ phase }) => !phase || phase === day.phase
        );
        const chosen: Sitter[] = [];
        while (chosen.length < Math.min(count, pool.length)) {
            const rest = pool.filter((sitter) => !chosen.includes(sitter));
            chosen.push(rest[random.weightedIndex(rest.map(({ weight }) => weight))]);
        }
        return chosen;
    };

    // What changes one face from a picture to the next, the same way for everybody:
    // how far it is turned, the light it is in, the years going by.
    const axes = [direction(random), direction(random), direction(random)];
    const varied = (print: Float64Array, amounts: number[]): Float64Array =>
        print.map(
            (x, i) => x + amounts.reduce((sum, by, axis) => sum + 0.45 * by * axes[axis][i], 0)
        );

    const addFaces = (
        minute: number,
        asset: string,
        sitters: Sitter[],
        selfie: boolean,
        blur: number
    ) =>
        sitters.map((sitter, i): SceneFace => {
            const known = people.get(sitter);
            const count = sitters.length;
            const size = clamp((selfie ? 0.3 : 0.17) * random.range(0.8, 1.15), 0.05, 0.6 / count);
            const face = {
                look: sitter.look,
                x: clamp((i + 0.5) / count + random.normal(0, 0.03), 0.12, 0.88),
                y: clamp(0.56 + random.normal(0, 0.05), 0.3, 0.8),
                size,
                roll: random.normal(0, 0.12),
                smiling: random.bool(0.62),
            };
            const quality = unit(0.62 - blur * 0.4 + random.normal(0, 0.14));
            // A third of a real library's faces are never looked at any closer.
            const analysed = random.bool(0.7);
            const blinks = random.bool(0.05);
            const guessed = known?.codes ?? sitter.codes;
            const yaw = random.normal(0, 0.3);
            const light = random.normal();
            const taken = (2 * minute) / (days.length * 1440) - 1;
            faces.push({
                source: 'apple-photos',
                uuid: uuidOf(random),
                asset,
                personKey: known?.key ?? uuidOf(random),
                person: sitter.name,
                keyFace: false,
                centerX: face.x,
                centerY: face.y,
                size,
                roll: face.roll,
                yaw,
                quality,
                blur: unit(blur * 0.7 + Math.abs(random.normal(0, 0.1))),
                print: printNear(
                    varied(known?.print ?? direction(random), [yaw / 0.3, light, taken]),
                    random.range(0.45, 0.85),
                    random
                ),
                attributes: analysed
                    ? {
                          ...guessed,
                          // One guess per face, not per person: some of them miss.
                          age: clamp((guessed.age ?? 4) + (random.bool(0.14) ? -1 : 0), 1, 5),
                          gender: random.bool(0.03) ? 3 - (guessed.gender ?? 1) : guessed.gender,
                          expression: face.smiling ? 2 : random.pick([1, 1, 3]),
                          smile: face.smiling ? 2 : 1,
                          has_smile: Number(face.smiling),
                          eyes: blinks ? 1 : 2,
                          left_eye_closed: Number(blinks),
                          right_eye_closed: Number(blinks),
                          gaze: random.pick([1, 1, 1, 2, 3]),
                          pose: random.pick([1, 1, 2, 3]),
                          face_mask: Number(random.bool(0.04)),
                      }
                    : {},
            });
            return face;
        });

    interface Shot {
        minute: number;
        day: LifeDay;
        kind: SceneKind;
        at: { lat: number; lon: number } | null;
        peopled: number;
        app?: 'whatsapp' | 'screenshot';
    }

    const take = ({ minute, day, kind, at, peopled, app }: Shot) => {
        const moment = atMinute(origin, minute);
        moment.setSeconds(random.int(0, 59));
        const uuid = uuidOf(random);
        const upright = app === 'screenshot' || random.bool(0.45);
        const [long, short] = app === 'screenshot' ? [2556, 1179] : [4032, 3024];
        const [width, height] = upright ? [short, long] : [long, short];
        const selfie = !app && peopled > 0 && random.bool(0.18);
        const blur = unit((kind === 'night' ? 0.25 : 0.05) + Math.abs(random.normal(0, 0.12)));

        const sitters =
            app !== 'screenshot' && (selfie || random.bool(peopled))
                ? gather(day, 1 + random.weightedIndex([0.45, 0.3, 0.15, 0.1]))
                : [];
        // Alex holds the phone, and is on the picture when it is turned round.
        const inFrame = selfie
            ? [CAST[0], ...sitters.filter((sitter) => sitter !== CAST[0])]
            : sitters.filter((sitter) => sitter !== CAST[0] || random.bool(0.3));
        if (kind === 'city' && !app && random.bool(0.12)) inFrame.push(stranger());

        const hour = moment.getHours() + moment.getMinutes() / 60;
        const drawn = addFaces(minute, uuid, inFrame, selfie, blur);
        const scene: Scene = {
            kind,
            hour,
            seed: random.int(0, 1e9),
            width,
            height,
            faces: drawn,
            blur,
        };
        scenes.set(uuid, scene);

        const quality = random.normal(0, 1) - blur * 2;
        const video = !app && random.bool(0.06);
        const burst = !app && !video && random.bool(0.02);
        const fond = quality > 0.9 && random.bool(0.3);
        const edited = random.bool(fond ? 0.35 : 0.04);
        const names = inFrame.flatMap(({ name }) => (name ? [name] : []));
        const portrait = !app && !video && inFrame.length === 1 && random.bool(0.3);
        const recent = day.phase === 'B';
        number += 1;

        photos.push({
            source: 'apple-photos',
            uuid,
            timestamp: localTimestamp(moment),
            date: localDate(moment),
            utcOffsetMinutes: -moment.getTimezoneOffset(),
            kind: video ? 'video' : 'photo',
            subtype:
                app === 'screenshot'
                    ? 'screenshot'
                    : video
                      ? random.bool(0.1)
                          ? 'slow-mo'
                          : null
                      : !app && random.bool(0.4)
                        ? 'live'
                        : null,
            filename:
                app === 'screenshot'
                    ? `IMG_${number}.PNG`
                    : app
                      ? `${uuid}.JPG`
                      : `IMG_${number}.${video ? 'MOV' : 'HEIC'}`,
            width,
            height,
            lat: at ? at.lat + random.normal(0, 0.0004) : null,
            lon: at ? at.lon + random.normal(0, 0.0006) : null,
            favorite: fond,
            selfie,
            portrait,
            burst,
            burstFrames: burst ? random.int(6, 34) : null,
            orientation: 1,
            edited,
            durationSeconds: video ? Math.round(random.logNormal(11, 0.7) * 10) / 10 : null,
            cameraMake: app ? null : 'Apple',
            cameraModel: app ? null : recent ? 'iPhone 15' : 'iPhone 11',
            lens: app
                ? null
                : `${recent ? 'iPhone 15' : 'iPhone 11'} ${selfie ? 'front' : 'back'} camera`,
            importedByApp:
                app === 'screenshot'
                    ? 'com.apple.springboard'
                    : app
                      ? 'net.whatsapp.WhatsApp'
                      : 'com.apple.camera',
            importedByName: app === 'screenshot' ? 'SpringBoard' : app ? 'WhatsApp' : 'Camera',
            importedBy: app === 'screenshot' ? 6 : app ? 3 : selfie ? 2 : 1,
            // Most pictures are never looked at again.
            views: random.bool(fond ? 0.05 : 0.5)
                ? 0
                : Math.round(random.logNormal(2, fond ? 1.2 : 0.7)),
            plays: video ? random.int(0, 6) : 0,
            shares: random.bool(fond ? 0.4 : 0.05) ? random.int(1, 3) : 0,
            faces: inFrame.length,
            people: [...new Set(names)],
            // A screenshot is seldom scored.
            scores:
                app === 'screenshot' && random.bool(0.9) ? {} : scoresOf(quality, scene, random),
        });
    };

    for (const episode of agenda.episodes) {
        const day = days[Math.floor(episode.from / 1440)];
        if (!day) continue;
        const length = episode.to - episode.from;

        if (episode.type === 'move') {
            // The hike is a loop on foot, photographed on the way.
            if (!day.outings.includes('hike') || episode.mode !== 'walk' || length < 60) continue;
            for (let left = random.int(4, 14); left > 0; left -= 1) {
                const share = random.float();
                const [lat, lon] = episode.path[Math.floor(share * (episode.path.length - 1))];
                take({
                    minute: episode.from + share * length,
                    day,
                    kind: 'forest',
                    at: { lat, lon },
                    peopled: 0.3,
                });
            }
            continue;
        }

        const { activity, place } = episode;
        const rate = PER_HOUR[activity];
        if (!rate) continue;
        const expected = (rate * Math.min(length, 240)) / 60;
        const count = Math.floor(random.logNormal(expected, 0.8) * 0.5 + random.float() * 0.9);
        // Pictures come a few at once, not spread over the afternoon.
        let minute = episode.from + random.float() * length;
        for (let left = Math.min(count, 45); left > 0; left -= 1) {
            if (random.bool(0.3)) minute = episode.from + random.float() * length;
            else minute = Math.min(episode.to - 0.1, minute + random.range(0.1, 1.5));
            take({
                minute,
                day,
                kind: sceneOf(activity, day, random),
                at: place,
                peopled: PEOPLED[activity] ?? 0,
            });
        }
    }

    // What lands in the library without a camera: screenshots, and what friends send.
    days.forEach((day, index) => {
        const waking = () => index * 1440 + random.range(8.5, 23.5) * 60;
        for (let left = random.weightedIndex([0.62, 0.25, 0.09, 0.04]); left > 0; left -= 1) {
            take({
                minute: waking(),
                day,
                kind: 'screen',
                at: null,
                peopled: 0,
                app: 'screenshot',
            });
        }
        const sent = random.bool(0.12 + 0.1 * summer(day.start)) ? random.int(1, 4) : 0;
        for (let left = sent; left > 0; left -= 1) {
            const kind = random.pick<SceneKind>(['table', 'room', 'park', 'city']);
            take({ minute: waking(), day, kind, at: null, peopled: 0.6, app: 'whatsapp' });
        }
    });

    // Photos shows each person by the best of their faces.
    const best = new Map<string, PhotoFace>();
    for (const face of faces) {
        const held = best.get(face.personKey!);
        if (!held || face.quality! + face.size! > held.quality! + held.size!) {
            best.set(face.personKey!, face);
        }
    }
    for (const face of best.values()) face.keyFace = true;

    photos.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return { photos, faces, scenes };
}
