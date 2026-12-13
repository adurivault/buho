/// <reference lib="webworker" />
import { ISLANDS, centre, graph, layout, nearest, principal } from './resemblance';

/**
 * Lays faces out by resemblance off the page's thread. Sends back, in order:
 * the centred vectors (the page finds look-alikes with them), the three
 * principal directions — an arrangement in a few tenths of a second, flat
 * from the first two — then the islands on a flat map, then in space. The
 * page shows what it has and glides to the rest; the noisy steps in between
 * are not worth watching.
 */

export interface FaceMapRequest {
    prints: Float32Array;
    n: number;
    d: number;
}

export type FaceMapMessage =
    | { type: 'centred'; vectors: Float32Array }
    | { type: 'principal'; positions: Float32Array }
    | { type: 'stage'; stage: 'neighbours' | 'flat' | 'space' }
    | { type: 'progress'; share: number }
    | { type: 'islands'; dims: 2 | 3; positions: Float32Array };

const post = (message: FaceMapMessage, transfer: Transferable[] = []) =>
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer);

self.onmessage = (event: MessageEvent<FaceMapRequest>) => {
    const { prints, n, d } = event.data;
    const vectors = centre(prints, n, d);
    const copy = vectors.slice();
    post({ type: 'centred', vectors: copy }, [copy.buffer]);
    const space = principal(vectors, n, d, 3);
    const first = space.slice();
    post({ type: 'principal', positions: first }, [first.buffer]);
    post({ type: 'stage', stage: 'neighbours' });
    const edges = graph(nearest(vectors, n, d, ISLANDS.neighbours), n);
    for (const dims of [2, 3] as const) {
        post({ type: 'stage', stage: dims === 2 ? 'flat' : 'space' });
        const start = dims === 3 ? space : flatten(space, n);
        const positions = layout(edges, start, n, {
            ...ISLANDS,
            every: 20,
            onEpoch: (_, epoch, epochs) => post({ type: 'progress', share: epoch / epochs }),
        });
        post({ type: 'islands', dims, positions }, [positions.buffer]);
    }
};

/** The first two of three coordinates. */
function flatten(space: Float32Array, n: number): Float32Array {
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
        out[i * 2] = space[i * 3];
        out[i * 2 + 1] = space[i * 3 + 1];
    }
    return out;
}
