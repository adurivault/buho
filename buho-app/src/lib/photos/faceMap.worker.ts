/// <reference lib="webworker" />
import { centre, graph, layout, nearest, principal } from './resemblance';

/**
 * Lays faces out by resemblance off the page's thread: the nearest prints of
 * every face are a few billion multiplications, the layout a few seconds of
 * nudging. Sends back the centred vectors first (the page finds look-alikes
 * with them), then the layout every few epochs, so the map can be watched
 * forming.
 */

export interface FaceMapRequest {
    prints: Float32Array;
    n: number;
    d: number;
}

export type FaceMapMessage =
    | { type: 'centred'; vectors: Float32Array }
    | { type: 'stage'; stage: 'neighbours' | 'layout' }
    | { type: 'progress'; positions: Float32Array; epoch: number; epochs: number; done: boolean };

const post = (message: FaceMapMessage, transfer: Transferable[] = []) =>
    (self as unknown as DedicatedWorkerGlobalScope).postMessage(message, transfer);

self.onmessage = (event: MessageEvent<FaceMapRequest>) => {
    const { prints, n, d } = event.data;
    const vectors = centre(prints, n, d);
    const copy = vectors.slice();
    post({ type: 'centred', vectors: copy }, [copy.buffer]);
    post({ type: 'stage', stage: 'neighbours' });
    const edges = graph(nearest(vectors, n, d, 15), n);
    post({ type: 'stage', stage: 'layout' });
    const start = principal(vectors, n, d);
    // The first frames straight away, so the map shows before it settles.
    const positions = layout(edges, start, n, {
        epochs: 250,
        every: 5,
        onEpoch: (y, epoch, epochs) => {
            const frame = y.slice();
            post({ type: 'progress', positions: frame, epoch, epochs, done: false }, [
                frame.buffer,
            ]);
        },
    });
    post({ type: 'progress', positions, epoch: 250, epochs: 250, done: true }, [positions.buffer]);
};
