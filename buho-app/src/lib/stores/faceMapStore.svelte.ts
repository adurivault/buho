import type { PrintedFace } from '#lib/data/queries/photosQueries.ts';
import { libraryCount, onLibrariesChange } from '#lib/data/sources/applePhotos/previews.ts';
import type { FaceMapMessage } from '#lib/photos/faceMap.worker.ts';

/**
 * The map of faces by resemblance, worked out once per library in a worker
 * and kept for the session, in memory only, like everything else. Pages read
 * it as it forms: the centred prints first, then the layout as it settles.
 */

let faces = $state.raw<PrintedFace[]>([]);
let vectors = $state.raw<Float32Array | null>(null);
let positions = $state.raw<Float32Array | null>(null);
let stage = $state<'idle' | 'neighbours' | 'layout' | 'done'>('idle');
let progress = $state(0);
let key = '';
let worker: Worker | null = null;

const keyOf = (list: PrintedFace[]) =>
    `${list.length}:${list[0]?.uuid ?? ''}:${list[list.length - 1]?.uuid ?? ''}`;

export const faceMap = {
    get faces() {
        return faces;
    },
    /** The prints less what they all share, unit length: what look-alikes are measured on. */
    get vectors() {
        return vectors;
    },
    /** x, y for each face, as far as the layout has got. */
    get positions() {
        return positions;
    },
    get stage() {
        return stage;
    },
    /** How far the layout has got, 0 to 1. */
    get progress() {
        return progress;
    },

    /** Lay these faces out, unless they are the ones already laid out. */
    compute(list: PrintedFace[]): void {
        const next = keyOf(list);
        if (next === key) return;
        key = next;
        worker?.terminate();
        faces = list;
        vectors = null;
        positions = null;
        progress = 0;
        if (list.length < 3) {
            stage = 'idle';
            return;
        }
        const d = list[0].print.length;
        const prints = new Float32Array(list.length * d);
        list.forEach((face, i) => prints.set(face.print, i * d));
        stage = 'neighbours';
        const started = new Worker(new URL('../photos/faceMap.worker.ts', import.meta.url), {
            type: 'module',
        });
        worker = started;
        started.onmessage = (event: MessageEvent<FaceMapMessage>) => {
            if (worker !== started) return;
            const message = event.data;
            if (message.type === 'centred') vectors = message.vectors;
            else if (message.type === 'stage') stage = message.stage;
            else {
                positions = message.positions;
                progress = message.epoch / message.epochs;
                if (message.done) {
                    stage = 'done';
                    started.terminate();
                    worker = null;
                }
            }
        };
        started.postMessage({ prints, n: list.length, d }, [prints.buffer]);
    },

    /** Let go of the map, with the library it came from. */
    forget(): void {
        worker?.terminate();
        worker = null;
        key = '';
        faces = [];
        vectors = null;
        positions = null;
        stage = 'idle';
        progress = 0;
    },
};

// The data cleared, the library let go: the map goes with it.
onLibrariesChange(() => {
    if (libraryCount() === 0) faceMap.forget();
});
