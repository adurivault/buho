import { onLibrariesChange, type PreviewSize } from '#lib/data/sources/applePhotos/previews.ts';
import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
import { alignFace } from './flipbook';

/**
 * Faces cut out of the library's previews, kept small, for the faces page.
 *
 * A flipbook redraws a face at every step of the slider and a wall draws
 * hundreds at once, so a face is cut once — a square around it, wide enough
 * to be levelled without bare corners — and the preview it came from is let
 * go: holding hundreds of decoded previews would take gigabytes, the cuts a
 * few dozen megabytes. Cuts are made a few at a time, the most wanted first,
 * and held in memory only, like the library they come from.
 */

export type CutFace = Pick<FlipFace, 'uuid' | 'asset' | 'centerX' | 'centerY' | 'size' | 'roll'>;

export interface FaceCut {
    image: HTMLCanvasElement;
    /** The face's diameter in the cut's pixels; its centre is the cut's. */
    diameter: number;
    /** The turn that levels it. */
    angle: number;
}

/**
 * How much wider than the face a cut is: room for hair and chin, and for
 * turning it any way without its corners showing in the flipbook's square.
 */
const REACH = 3.2;
/** The largest cut kept, in pixels: a wall token needs little, the flipbook more. */
const MAX_SIDE: Record<PreviewSize, number> = { small: 56, large: 560 };
/** How many cuts of each size are kept before the least recently used goes. */
const LIMIT: Record<PreviewSize, number> = { small: 6000, large: 140 };
const CONCURRENCY = 4;

/** Where to cut a face out of an image `width` × `height`, and how large to keep it. */
export function cutRegion(
    face: Pick<CutFace, 'centerX' | 'centerY' | 'size'>,
    width: number,
    height: number,
    maxSide: number
): { x: number; y: number; span: number; side: number } {
    const diameter = face.size * Math.max(width, height);
    const span = Math.max(1, diameter * REACH);
    return {
        x: face.centerX * width - span / 2,
        y: (1 - face.centerY) * height - span / 2,
        span,
        side: Math.max(1, Math.min(maxSide, Math.ceil(span))),
    };
}

/**
 * Who wants a cut: the faces of the group on screen, dropped when another
 * group is shown, or the people's faces, which stay whatever the group.
 */
export type CutScope = 'group' | 'people';

interface Task {
    key: string;
    face: CutFace;
    size: PreviewSize;
    priority: number;
    scope: CutScope;
}

const cuts: Record<PreviewSize, Map<string, FaceCut | null>> = {
    small: new Map(),
    large: new Map(),
};
const queued = new Map<string, Task>();
const running = new Set<string>();
const listeners = new Set<() => void>();
let notifyScheduled = false;

const keyOf = (uuid: string, size: PreviewSize) => `${size}:${uuid}`;

// Another library dropped, or every one let go: the cuts came from the old ones.
onLibrariesChange(() => {
    cuts.small.clear();
    cuts.large.clear();
    queued.clear();
});

/** Tell the pages once per frame, however many cuts came in. */
function notify() {
    if (notifyScheduled) return;
    notifyScheduled = true;
    requestAnimationFrame(() => {
        notifyScheduled = false;
        listeners.forEach((listener) => listener());
    });
}

/** Be told when cuts come in. Returns the unsubscribe. */
export function onCuts(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** The cut of a face if it is made; null if it can't be; undefined if not yet. */
export function peekCut(uuid: string, size: PreviewSize): FaceCut | null | undefined {
    const store = cuts[size];
    if (!store.has(uuid)) return undefined;
    const cut = store.get(uuid)!;
    // Used again: last to go.
    store.delete(uuid);
    store.set(uuid, cut);
    return cut;
}

/**
 * Ask for a face's cut. The highest priority is made first; asking again
 * raises a waiting face's priority, never lowers it.
 */
export function wantCut(
    face: CutFace,
    size: PreviewSize,
    priority = 0,
    scope: CutScope = 'group'
): void {
    if (!photoPreviews.available) return;
    const key = keyOf(face.uuid, size);
    if (cuts[size].has(face.uuid) || running.has(key)) return;
    const task = queued.get(key);
    if (task) {
        task.priority = Math.max(task.priority, priority);
        if (scope === 'people') task.scope = scope;
    } else {
        queued.set(key, { key, face, size, priority, scope });
    }
    pump();
}

/** Forget the group's faces still waiting, for when another group is shown. */
export function dropWanted(scope: CutScope = 'group'): void {
    for (const [key, task] of queued) if (task.scope === scope) queued.delete(key);
}

function pump() {
    while (running.size < CONCURRENCY && queued.size) {
        let next: Task | null = null;
        for (const task of queued.values()) if (!next || task.priority > next.priority) next = task;
        if (!next) return;
        const task = next;
        queued.delete(task.key);
        running.add(task.key);
        void cut(task.face, task.size)
            .catch(() => null)
            .then((made) => {
                running.delete(task.key);
                const store = cuts[task.size];
                store.set(task.face.uuid, made);
                while (store.size > LIMIT[task.size]) {
                    store.delete(store.keys().next().value as string);
                }
                notify();
                pump();
            });
    }
}

async function cut(face: CutFace, size: PreviewSize): Promise<FaceCut | null> {
    const url = await photoPreviews.url(face.asset, size);
    if (!url) return null;
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const region = cutRegion(face, width, height, MAX_SIDE[size]);
    const canvas = document.createElement('canvas');
    canvas.width = region.side;
    canvas.height = region.side;
    const context = canvas.getContext('2d');
    if (!context) return null;
    // A region past the picture's edge is clipped, and stays transparent.
    context.drawImage(
        image,
        region.x,
        region.y,
        region.span,
        region.span,
        0,
        0,
        region.side,
        region.side
    );
    const { angle } = alignFace(face, width, height, 1);
    return {
        image: canvas,
        diameter: (face.size * Math.max(width, height) * region.side) / region.span,
        angle,
    };
}

/**
 * Draw a cut into the square at (`x`, `y`), `out` pixels wide, its face
 * `fill` of it across and levelled. The caller clips.
 */
export function drawCut(
    context: CanvasRenderingContext2D,
    cut: FaceCut,
    x: number,
    y: number,
    out: number,
    fill: number,
    level = true
): void {
    const scale = (out * fill) / cut.diameter;
    context.save();
    context.translate(x + out / 2, y + out / 2);
    if (level) context.rotate(cut.angle);
    context.scale(scale, scale);
    context.drawImage(cut.image, -cut.image.width / 2, -cut.image.height / 2);
    context.restore();
}
