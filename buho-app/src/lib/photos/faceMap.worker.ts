/// <reference lib="webworker" />
import { ISLANDS, centre, graph, layout, nearest, principal } from './resemblance';

/**
 * Lays faces out by resemblance off the page's thread. Sends back, in order:
 * the centred vectors (the page finds look-alikes with them), the two
 * principal directions — a first arrangement, in a few tenths of a second —
 * how far the islands have got, and the islands once they have settled. The
 * page shows the first arrangement and glides to the islands: the steps in
 * between are noise, not worth watching.
 */

export interface FaceMapRequest {
    prints: Float32Array;
    n: number;
    d: number;
}

export type FaceMapMessage =
    | { type: 'centred'; vectors: Float32Array }
    | { type: 'principal'; positions: Float32Array }
    | { type: 'stage'; stage: 'neighbours' | 'layout' }
    | { type: 'progress'; share: number }
    | { type: 'islands'; positions: Float32Array };

const post = (message: FaceMapMessage, transfer: Transferable[] = []) =>
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer);

self.onmessage = (event: MessageEvent<FaceMapRequest>) => {
    const { prints, n, d } = event.data;
    const vectors = centre(prints, n, d);
    const copy = vectors.slice();
    post({ type: 'centred', vectors: copy }, [copy.buffer]);
    const start = principal(vectors, n, d);
    const first = start.slice();
    post({ type: 'principal', positions: first }, [first.buffer]);
    post({ type: 'stage', stage: 'neighbours' });
    const edges = graph(nearest(vectors, n, d, ISLANDS.neighbours), n);
    post({ type: 'stage', stage: 'layout' });
    const positions = layout(edges, start, n, {
        ...ISLANDS,
        every: 20,
        onEpoch: (_, epoch, epochs) => post({ type: 'progress', share: epoch / epochs }),
    });
    post({ type: 'islands', positions }, [positions.buffer]);
};
