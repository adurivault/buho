import type { FileSystemEntryLike } from '#lib/data/import/fsEntries.ts';
import { ROLL_SIGN } from '#lib/photos/flipbook.ts';
import type { Scene, SceneFace, SceneKind } from './photos';
import { Random } from './random';

/**
 * The sample library's pictures: a few flat shapes each, drawn from the scene
 * its row comes with, when a page asks to see it.
 *
 * They are handed over as the folder a Photos library keeps its previews in, so
 * they are found, cut and forgotten by the same code as real ones (see
 * `applePhotos/previews.ts`).
 *
 * The colours are what is in the picture, and no more follow the theme than a
 * photograph would.
 */

type Context = CanvasRenderingContext2D;

const SKY: Record<'day' | 'gold' | 'night' | 'dawn', [string, string]> = {
    dawn: ['#c9d6df', '#f6e1c3'],
    day: ['#7fb7e0', '#dceefb'],
    gold: ['#f2a65a', '#f9dcc4'],
    night: ['#1b2440', '#3a3f63'],
};

const skyAt = (hour: number) =>
    SKY[hour < 7 || hour >= 21 ? 'night' : hour < 9 ? 'dawn' : hour >= 18.5 ? 'gold' : 'day'];

function gradient(context: Context, height: number, [top, bottom]: [string, string]) {
    const fill = context.createLinearGradient(0, 0, 0, height);
    fill.addColorStop(0, top);
    fill.addColorStop(1, bottom);
    return fill;
}

/** A ridge from one side to the other, filled down to the bottom. */
function ridge(
    context: Context,
    [width, height]: [number, number],
    random: Random,
    { base, relief, peaks, fill }: { base: number; relief: number; peaks: number; fill: string }
) {
    context.fillStyle = fill;
    context.beginPath();
    context.moveTo(0, height);
    for (let i = 0; i <= peaks; i += 1) {
        const y = height * (base - relief * (i % 2 ? random.range(0.5, 1) : random.range(0, 0.4)));
        context.lineTo((width * i) / peaks, y);
    }
    context.lineTo(width, height);
    context.fill();
}

function disc(context: Context, x: number, y: number, radius: number, fill: string) {
    context.fillStyle = fill;
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fill();
}

function trees(
    context: Context,
    [w, h]: [number, number],
    random: Random,
    count: number,
    base: number
) {
    for (let i = 0; i < count; i += 1) {
        const x = random.range(0, w);
        const tall = h * random.range(0.18, 0.42);
        const foot = h * (base + random.range(-0.03, 0.08));
        context.fillStyle = '#5b4636';
        context.fillRect(x - w * 0.006, foot - tall * 0.5, w * 0.012, tall * 0.5);
        disc(
            context,
            x,
            foot - tall * 0.65,
            tall * 0.35,
            random.pick(['#4f7942', '#6a994e', '#386641'])
        );
    }
}

const BACKDROPS: Record<
    SceneKind,
    (context: Context, size: [number, number], random: Random, hour: number) => void
> = {
    sea(context, [w, h], random, hour) {
        disc(
            context,
            w * random.range(0.15, 0.85),
            h * random.range(0.15, 0.4),
            w * 0.05,
            '#fff4d6'
        );
        context.fillStyle = hour >= 21 ? '#22314f' : random.pick(['#2f7f9e', '#3a8fb7', '#2a9d8f']);
        context.fillRect(0, h * 0.52, w, h * 0.3);
        context.fillStyle = 'rgb(255 255 255 / 0.35)';
        for (let i = 0; i < 12; i += 1) {
            context.fillRect(
                random.range(0, w),
                h * random.range(0.54, 0.8),
                w * random.range(0.04, 0.16),
                h * 0.004
            );
        }
        ridge(context, [w, h], random, { base: 0.84, relief: 0.05, peaks: 5, fill: '#e5cfa0' });
    },
    mountain(context, size, random) {
        ridge(context, size, random, { base: 0.6, relief: 0.42, peaks: 6, fill: '#8fa3b5' });
        ridge(context, size, random, { base: 0.75, relief: 0.28, peaks: 8, fill: '#5f7f73' });
        ridge(context, size, random, { base: 0.92, relief: 0.12, peaks: 5, fill: '#4b6b4a' });
    },
    city(context, [w, h], random, hour) {
        const lit = hour >= 19 || hour < 7;
        for (let x = 0; x < w;) {
            const wide = w * random.range(0.09, 0.2);
            const tall = h * random.range(0.3, 0.68);
            context.fillStyle = random.pick([
                '#c9b79c',
                '#b08968',
                '#a5a58d',
                '#cb997e',
                '#8d99ae',
            ]);
            context.fillRect(x, h * 0.88 - tall, wide + 1, tall);
            context.fillStyle = lit ? '#ffe8a3' : 'rgb(40 50 70 / 0.45)';
            for (let row = 0; row * h * 0.09 < tall - h * 0.08; row += 1) {
                for (let column = 0; column < 3; column += 1) {
                    if (lit && random.bool(0.5)) continue;
                    context.fillRect(
                        x + wide * (0.16 + column * 0.27),
                        h * (0.92 + row * 0.09) - tall,
                        wide * 0.13,
                        h * 0.045
                    );
                }
            }
            x += wide;
        }
        context.fillStyle = '#6c6a67';
        context.fillRect(0, h * 0.88, w, h * 0.12);
    },
    park(context, size, random) {
        const [w, h] = size;
        context.fillStyle = '#8fb56b';
        context.fillRect(0, h * 0.62, w, h * 0.38);
        trees(context, size, random, 7, 0.68);
    },
    forest(context, size, random) {
        const [w, h] = size;
        context.fillStyle = '#7a8f55';
        context.fillRect(0, h * 0.58, w, h * 0.42);
        trees(context, size, random, 20, 0.66);
        for (let i = 0; i < 4; i += 1) {
            disc(
                context,
                random.range(0, w),
                h * random.range(0.86, 1),
                w * random.range(0.05, 0.12),
                '#a8a39d'
            );
        }
    },
    museum(context, [w, h], random) {
        context.fillStyle = random.pick(['#e9e4da', '#d8cfc4', '#b8c4bb']);
        context.fillRect(0, 0, w, h);
        context.fillStyle = '#b08d62';
        context.fillRect(0, h * 0.84, w, h * 0.16);
        const count = random.int(1, 3);
        for (let i = 0; i < count; i += 1) {
            const wide = (w / count) * random.range(0.45, 0.7);
            const tall = h * random.range(0.3, 0.5);
            const x = (w * (i + 0.5)) / count - wide / 2;
            const y = h * 0.42 - tall / 2;
            context.fillStyle = '#8c6a3f';
            context.fillRect(x - w * 0.012, y - w * 0.012, wide + w * 0.024, tall + w * 0.024);
            context.save();
            context.beginPath();
            context.rect(x, y, wide, tall);
            context.clip();
            context.fillStyle = random.pick(['#264653', '#e9c46a', '#f1faee', '#6d6875']);
            context.fillRect(x, y, wide, tall);
            for (let blot = 0; blot < 7; blot += 1) {
                const fill = random.pick(['#e76f51', '#2a9d8f', '#f4a261', '#457b9d', '#ffcdb2']);
                disc(
                    context,
                    x + random.float() * wide,
                    y + random.float() * tall,
                    wide * random.range(0.08, 0.3),
                    fill
                );
            }
            context.restore();
        }
    },
    table(context, [w, h], random) {
        context.fillStyle = random.pick(['#a47148', '#d6ccc2', '#6b705c', '#bc6c25']);
        context.fillRect(0, 0, w, h);
        for (let i = random.int(2, 4); i > 0; i -= 1) {
            const x = w * random.range(0.15, 0.85);
            const y = h * random.range(0.2, 0.85);
            const radius = Math.min(w, h) * random.range(0.14, 0.24);
            disc(context, x, y, radius, '#f8f5f0');
            disc(context, x, y, radius * 0.78, '#ece5da');
            for (let bite = 0; bite < 6; bite += 1) {
                const fill = random.pick(['#bc4749', '#6a994e', '#f2cc8f', '#e07a5f', '#7f5539']);
                disc(
                    context,
                    x + radius * random.range(-0.45, 0.45),
                    y + radius * random.range(-0.45, 0.45),
                    radius * random.range(0.12, 0.28),
                    fill
                );
            }
        }
    },
    night(context, [w, h], random) {
        context.fillStyle = '#2b1f2e';
        context.fillRect(0, 0, w, h);
        for (let i = 0; i < 16; i += 1) {
            const fill = random.pick(['255 183 77', '239 83 80', '126 87 194', '77 182 172']);
            disc(
                context,
                random.range(0, w),
                random.range(0, h * 0.7),
                w * random.range(0.02, 0.08),
                `rgb(${fill} / ${random.range(0.15, 0.5)})`
            );
        }
        context.fillStyle = '#4a2f27';
        context.fillRect(0, h * 0.82, w, h * 0.18);
    },
    room(context, [w, h], random) {
        context.fillStyle = random.pick(['#e6d5c3', '#cad2c5', '#d9dee4', '#eddcd2']);
        context.fillRect(0, 0, w, h);
        context.fillStyle = '#b1a08c';
        context.fillRect(0, h * 0.8, w, h * 0.2);
        context.fillStyle = '#cfe8f5';
        context.fillRect(w * 0.62, h * 0.12, w * 0.26, h * 0.34);
        context.fillStyle = random.pick(['#84a98c', '#6d597a', '#b56576', '#355070']);
        context.fillRect(w * random.range(0.05, 0.2), h * 0.6, w * 0.45, h * 0.24);
    },
    screen(context, [w, h], random) {
        context.fillStyle = random.bool(0.4) ? '#17181c' : '#fbfbfd';
        context.fillRect(0, 0, w, h);
        for (let y = h * 0.1; y < h * 0.92;) {
            const tall = h * random.pick([0.02, 0.02, 0.035, 0.12]);
            const mine = random.bool(0.4);
            const wide = w * random.range(0.35, 0.7);
            context.fillStyle = mine ? '#4f8ef7' : 'rgb(140 145 160 / 0.35)';
            context.beginPath();
            context.roundRect(mine ? w * 0.94 - wide : w * 0.06, y, wide, tall, w * 0.02);
            context.fill();
            y += tall + h * 0.015;
        }
    },
};

/** Head and shoulders, where the row says the face is. */
function drawPerson(context: Context, [w, h]: [number, number], face: SceneFace) {
    const { look, smiling } = face;
    const r = (face.size * Math.max(w, h)) / 2;
    context.save();
    context.translate(face.x * w, (1 - face.y) * h);

    context.fillStyle = look.clothes;
    context.beginPath();
    context.ellipse(0, r * 3, r * 1.7, r * 1.75, 0, Math.PI, 2 * Math.PI);
    context.rect(-r * 1.7, r * 2.99, r * 3.4, h);
    context.fill();

    context.rotate(ROLL_SIGN * face.roll);
    if (look.cut === 'long') {
        context.fillStyle = look.hair;
        context.beginPath();
        context.roundRect(-r * 1.08, -r * 0.7, r * 2.16, r * 2.3, r * 0.6);
        context.fill();
    }
    if (look.cut === 'bun') disc(context, 0, -r * 1.2, r * 0.42, look.hair);
    context.fillStyle = look.skin;
    context.fillRect(-r * 0.32, r * 0.6, r * 0.64, r * 0.8);
    if (look.cut === 'curly') {
        for (let i = 0; i <= 8; i += 1) {
            const turn = Math.PI * (1 + i / 8);
            disc(
                context,
                Math.cos(turn) * r * 0.92,
                Math.sin(turn) * r * 0.85 - r * 0.1,
                r * 0.4,
                look.hair
            );
        }
    }
    context.fillStyle = look.skin;
    context.beginPath();
    context.ellipse(0, 0, r * 0.86, r, 0, 0, 2 * Math.PI);
    context.fill();
    if (look.cut !== 'none') {
        context.fillStyle = look.hair;
        context.beginPath();
        context.ellipse(0, -r * 0.18, r * 0.9, r * 0.9, 0, Math.PI * 1.08, Math.PI * 1.92);
        context.fill();
    }
    if (look.beard) {
        context.fillStyle = look.cut === 'none' ? '#4a4a4a' : look.hair;
        context.beginPath();
        context.ellipse(0, r * 0.35, r * 0.72, r * 0.66, 0, 0.1, Math.PI - 0.1);
        context.fill();
    }

    for (const side of [-1, 1]) disc(context, side * r * 0.33, -r * 0.05, r * 0.08, '#2a211c');
    context.lineWidth = r * 0.07;
    if (look.glasses) {
        context.strokeStyle = '#2f2a28';
        context.beginPath();
        for (const side of [-1, 1]) {
            context.moveTo(side * r * 0.33 + r * 0.24, -r * 0.05);
            context.arc(side * r * 0.33, -r * 0.05, r * 0.24, 0, 2 * Math.PI);
        }
        context.stroke();
    }
    context.strokeStyle = '#8c3b32';
    context.beginPath();
    if (smiling) context.arc(0, r * 0.28, r * 0.3, 0.15 * Math.PI, 0.85 * Math.PI);
    else {
        context.moveTo(-r * 0.2, r * 0.48);
        context.lineTo(r * 0.2, r * 0.48);
    }
    context.stroke();
    context.restore();
}

/** Draw a scene over a canvas `width` × `height` pixels. */
export function drawScene(context: Context, scene: Scene, width: number, height: number): void {
    const size: [number, number] = [width, height];
    const random = new Random(scene.seed);
    context.fillStyle = gradient(context, height, skyAt(scene.hour));
    context.fillRect(0, 0, width, height);
    BACKDROPS[scene.kind](context, size, random, scene.hour);
    // Those further away first, so the nearest stands in front.
    for (const face of [...scene.faces].sort((a, b) => a.size - b.size)) {
        drawPerson(context, size, face);
    }
}

/** A scene as a JPEG, its longer side `side` pixels. */
async function render(scene: Scene, side: number): Promise<Blob> {
    const scale = side / Math.max(scene.width, scene.height);
    const sheet = document.createElement('canvas');
    sheet.width = Math.round(scene.width * scale);
    sheet.height = Math.round(scene.height * scale);
    const context = sheet.getContext('2d');
    if (!context) throw new Error('No canvas to draw the sample pictures on');
    if (scene.blur > 0.2) context.filter = `blur(${(scene.blur * side) / 90}px)`;
    drawScene(context, scene, sheet.width, sheet.height);
    return new Promise((resolve, reject) =>
        sheet.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('Could not draw a sample picture'))),
            'image/jpeg',
            0.85
        )
    );
}

const folder = (name: string, children: () => FileSystemEntryLike[]): FileSystemEntryLike => ({
    name,
    fullPath: `/sample.photoslibrary/${name}`,
    isFile: false,
    isDirectory: true,
    createReader() {
        let read = false;
        return {
            readEntries(done) {
                // Asked again from inside `done`, until it hands over nothing.
                const batch = read ? [] : children();
                read = true;
                done(batch);
            },
        };
    },
});

/** A folder of previews by the first character of the picture's uuid, as Photos sorts them. */
function shards(scenes: Map<string, Scene>, side: number): FileSystemEntryLike[] {
    const byShard = new Map<string, FileSystemEntryLike[]>();
    for (const [uuid, scene] of scenes) {
        const name = `${uuid}.jpeg`;
        const file: FileSystemEntryLike = {
            name,
            fullPath: name,
            isFile: true,
            isDirectory: false,
            file: (done, failed) => {
                render(scene, side).then((blob) => done(new File([blob], name)), failed);
            },
        };
        const shard = uuid.charAt(0);
        const files = byShard.get(shard);
        if (files) files.push(file);
        else byShard.set(shard, [file]);
    }
    return [...byShard].map(([shard, files]) => folder(shard, () => files));
}

/** The folder these pictures would be in, were they a Photos library. */
export const sampleLibrary = (scenes: Map<string, Scene>): FileSystemEntryLike =>
    folder('sample', () => [
        folder('resources', () => [
            folder('derivatives', () => [
                ...shards(scenes, 1024),
                folder('masters', () => shards(scenes, 256)),
            ]),
        ]),
    ]);
