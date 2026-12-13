/**
 * Faces laid out by resemblance, from their faceprints: each face a point,
 * near the faces whose prints point the same way. The layout is the one UMAP
 * makes — a graph of each face's nearest prints, then points pulled along its
 * edges and pushed from random others — written out here rather than taken
 * from a package, small enough to run in a worker on a few thousand faces.
 *
 * Pure: no DOM. Vectors are row-major, `n` rows of `d` numbers.
 */

/** A small seeded generator (mulberry32), so a layout comes out the same every time. */
export function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * The vectors less what they all share, made unit length again: every face
 * print leans the same general way, and only what is left tells faces apart.
 */
export function centre(vectors: Float32Array, n: number, d: number): Float32Array {
    const mean = new Float64Array(d);
    for (let i = 0; i < n; i++) for (let k = 0; k < d; k++) mean[k] += vectors[i * d + k] / n;
    const out = new Float32Array(n * d);
    for (let i = 0; i < n; i++) {
        let squares = 0;
        for (let k = 0; k < d; k++) {
            const value = vectors[i * d + k] - mean[k];
            out[i * d + k] = value;
            squares += value * value;
        }
        const norm = Math.sqrt(squares) || 1;
        for (let k = 0; k < d; k++) out[i * d + k] /= norm;
    }
    return out;
}

export function dot(vectors: Float32Array, d: number, i: number, j: number): number {
    let sum = 0;
    const a = i * d;
    const b = j * d;
    for (let k = 0; k < d; k++) sum += vectors[a + k] * vectors[b + k];
    return sum;
}

export interface Neighbours {
    k: number;
    /** Row i: the k nearest of face i, most similar first. */
    index: Int32Array;
    similarity: Float32Array;
}

/** Each face's `k` most similar others, by the cosine of their unit vectors. */
export function nearest(vectors: Float32Array, n: number, d: number, k: number): Neighbours {
    const size = Math.max(1, Math.min(k, n - 1));
    const index = new Int32Array(n * size).fill(-1);
    const similarity = new Float32Array(n * size).fill(-Infinity);
    /** Keep row i sorted, most similar first; drop the least when full. */
    const offer = (i: number, j: number, s: number) => {
        const row = i * size;
        if (s <= similarity[row + size - 1]) return;
        let at = size - 1;
        while (at > 0 && similarity[row + at - 1] < s) {
            similarity[row + at] = similarity[row + at - 1];
            index[row + at] = index[row + at - 1];
            at--;
        }
        similarity[row + at] = s;
        index[row + at] = j;
    };
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const s = dot(vectors, d, i, j);
            offer(i, j, s);
            offer(j, i, s);
        }
    }
    return { k: size, index, similarity };
}

/** An edge of the graph: two faces, and how strongly they belong together, 0 to 1. */
export interface Edge {
    a: number;
    b: number;
    weight: number;
}

/**
 * UMAP's fuzzy graph: each face's nearest prints, weighted by how near they
 * are next to its nearest one (so dense and sparse corners count alike),
 * then made symmetric — an edge either face would draw.
 */
export function graph(neighbours: Neighbours, n: number): Edge[] {
    const { k, index, similarity } = neighbours;
    const target = Math.log2(k);
    const weights = new Map<number, number>();
    for (let i = 0; i < n; i++) {
        const row = i * k;
        const distance = (m: number) => 1 - similarity[row + m];
        const rho = distance(0);
        // The scale at which the k neighbours' weights add up to log2(k).
        let lo = 0;
        let hi = Infinity;
        let sigma = 1;
        for (let step = 0; step < 64; step++) {
            let sum = 0;
            for (let m = 0; m < k; m++) {
                if (index[row + m] < 0) continue;
                sum += Math.exp(-Math.max(0, distance(m) - rho) / sigma);
            }
            if (Math.abs(sum - target) < 1e-5) break;
            if (sum > target) {
                hi = sigma;
                sigma = (lo + hi) / 2;
            } else {
                lo = sigma;
                sigma = hi === Infinity ? sigma * 2 : (lo + hi) / 2;
            }
        }
        for (let m = 0; m < k; m++) {
            const j = index[row + m];
            if (j < 0) continue;
            const weight = Math.exp(-Math.max(0, distance(m) - rho) / Math.max(sigma, 1e-6));
            const key = i < j ? i * n + j : j * n + i;
            const other = weights.get(key);
            // Fuzzy union: a + b - ab.
            weights.set(key, other == null ? weight : other + weight - other * weight);
        }
    }
    return [...weights].map(([key, weight]) => ({ a: Math.floor(key / n), b: key % n, weight }));
}

/**
 * `components` numbers for each face — two for a flat map, three for a
 * space — along the vectors' principal directions, each scaled to ±10: a
 * start that already keeps the broad layout, so the layout only has to
 * settle it, and an arrangement of its own (PCA).
 */
export function principal(
    vectors: Float32Array,
    n: number,
    d: number,
    components = 2
): Float32Array {
    const out = new Float32Array(n * components);
    if (n === 0) return out;
    const next = random(7);
    const directions: Float64Array[] = [];
    for (let c = 0; c < components; c++) {
        let v = Float64Array.from({ length: d }, () => next() - 0.5);
        for (let iteration = 0; iteration < 40; iteration++) {
            // v ← Xᵀ X v, then away from the directions already found.
            const projected = new Float64Array(n);
            for (let i = 0; i < n; i++) {
                let sum = 0;
                for (let k = 0; k < d; k++) sum += vectors[i * d + k] * v[k];
                projected[i] = sum;
            }
            const w = new Float64Array(d);
            for (let i = 0; i < n; i++) {
                for (let k = 0; k < d; k++) w[k] += vectors[i * d + k] * projected[i];
            }
            for (const u of directions) {
                let along = 0;
                for (let k = 0; k < d; k++) along += w[k] * u[k];
                for (let k = 0; k < d; k++) w[k] -= along * u[k];
            }
            const norm = Math.hypot(...w) || 1;
            v = w.map((x) => x / norm);
        }
        directions.push(v);
    }
    for (let c = 0; c < components; c++) {
        let max = 1e-9;
        for (let i = 0; i < n; i++) {
            let sum = 0;
            for (let k = 0; k < d; k++) sum += vectors[i * d + k] * directions[c][k];
            out[i * components + c] = sum;
            max = Math.max(max, Math.abs(sum));
        }
        for (let i = 0; i < n; i++) out[i * components + c] *= 10 / max;
    }
    return out;
}

/** UMAP's curve for a minimum distance of 0.1 and a spread of 1. */
const A = 1.577;
const B = 0.895;

const clip = (x: number) => Math.max(-4, Math.min(4, x));

/**
 * The settings the faces page lays faces out with, measured on a real
 * library of 4,400 faces by how often a face's nearest dot is its own
 * person's: few neighbours and UMAP's tightest curve (minimum distance
 * 0.001) for compact islands, and steps that shrink as the cube of the time
 * left rather than evenly. With even steps the islands only formed in the
 * last few steps, out of noise; with these the layout reaches 78% and stops
 * moving well before the end, where the two principal directions alone
 * reach 20%.
 */
export const ISLANDS = {
    neighbours: 8,
    epochs: 400,
    negatives: 5,
    a: 1.929,
    b: 0.7915,
    decay: 3,
} as const;

export interface LayoutOptions {
    epochs?: number;
    seed?: number;
    /** Faces pushed away for each pull. */
    negatives?: number;
    /** UMAP's curve: how tightly near faces pack. The defaults are its minimum distance of 0.1. */
    a?: number;
    b?: number;
    /** How hard faces picked at random push, against the pulls of near ones. */
    repulsion?: number;
    /**
     * How fast the steps shrink: 1 shrinks them evenly to nothing, as UMAP
     * does; more spends longer on small steps, where the islands form.
     */
    decay?: number;
    /** Called every `every` epochs with the positions so far, to draw the map as it forms. */
    onEpoch?: (positions: Float32Array, epoch: number, epochs: number) => void;
    every?: number;
}

/**
 * The layout itself: points pulled together along the graph's edges, each
 * edge as often as it is strong, and pushed away from faces picked at random;
 * the steps shrink as the epochs go. Returns x, y for each face.
 */
export function layout(
    edges: Edge[],
    start: Float32Array,
    n: number,
    options: LayoutOptions = {}
): Float32Array {
    const epochs = options.epochs ?? 250;
    const negatives = options.negatives ?? 5;
    const every = options.every ?? 10;
    const curveA = options.a ?? A;
    const curveB = options.b ?? B;
    const repulsion = options.repulsion ?? 1;
    const decay = options.decay ?? 1;
    const next = random(options.seed ?? 1);
    const y = Float32Array.from(start);
    if (n < 2 || !edges.length) return y;
    // As many coordinates as the start gives: two for a map, three for a space.
    const dims = Math.round(start.length / n);
    const delta = new Float64Array(dims);
    const strongest = Math.max(...edges.map((e) => e.weight));
    const squared = (p: number, q: number) => {
        let sum = 0;
        for (let k = 0; k < dims; k++) {
            delta[k] = y[p * dims + k] - y[q * dims + k];
            sum += delta[k] * delta[k];
        }
        return sum;
    };
    for (let epoch = 0; epoch < epochs; epoch++) {
        const alpha = Math.pow(1 - epoch / epochs, decay);
        for (const { a, b, weight } of edges) {
            if (next() > weight / strongest) continue;
            // Each edge both ways, as UMAP walks its symmetric graph: a pull
            // from each end, and each end pushed from faces at random. Taken
            // one way only, pushes outweigh pulls two to one.
            for (const [head, tail] of [
                [a, b],
                [b, a],
            ]) {
                let d2 = squared(head, tail);
                if (d2 > 0) {
                    const pull =
                        (-2 * curveA * curveB * Math.pow(d2, curveB - 1)) /
                        (1 + curveA * Math.pow(d2, curveB));
                    for (let k = 0; k < dims; k++) {
                        const g = clip(pull * delta[k]) * alpha;
                        y[head * dims + k] += g;
                        y[tail * dims + k] -= g;
                    }
                }
                for (let s = 0; s < negatives; s++) {
                    const c = Math.floor(next() * n);
                    if (c === head) continue;
                    d2 = squared(head, c);
                    const push =
                        d2 > 0
                            ? (2 * repulsion * curveB) /
                              ((0.001 + d2) * (1 + curveA * Math.pow(d2, curveB)))
                            : 0;
                    for (let k = 0; k < dims; k++) {
                        y[head * dims + k] += (d2 > 0 ? clip(push * delta[k]) : 4) * alpha;
                    }
                }
            }
        }
        if (options.onEpoch && (epoch % every === every - 1 || epoch === epochs - 1)) {
            options.onEpoch(y, epoch + 1, epochs);
        }
    }
    return y;
}

// --- Look-alikes --------------------------------------------------------------------

/**
 * One unit vector per group — a person — the mean of its faces' vectors:
 * where that person's faces point on the whole. `group` gives each face's
 * group, or -1.
 */
export function centroids(
    vectors: Float32Array,
    d: number,
    group: Int32Array,
    groups: number
): Float32Array {
    const out = new Float32Array(groups * d);
    for (let i = 0; i < group.length; i++) {
        const g = group[i];
        if (g < 0) continue;
        for (let k = 0; k < d; k++) out[g * d + k] += vectors[i * d + k];
    }
    for (let g = 0; g < groups; g++) {
        let squares = 0;
        for (let k = 0; k < d; k++) squares += out[g * d + k] ** 2;
        const norm = Math.sqrt(squares) || 1;
        for (let k = 0; k < d; k++) out[g * d + k] /= norm;
    }
    return out;
}

/** The groups whose centroid is nearest group `of`'s, most alike first. */
export function closestGroups(
    centres: Float32Array,
    d: number,
    of: number,
    count: number,
    eligible: (g: number) => boolean = () => true
): { group: number; similarity: number }[] {
    const groups = centres.length / d;
    const out: { group: number; similarity: number }[] = [];
    for (let g = 0; g < groups; g++) {
        if (g === of || !eligible(g)) continue;
        out.push({ group: g, similarity: dot(centres, d, of, g) });
    }
    return out.sort((x, y) => y.similarity - x.similarity).slice(0, Math.max(0, count));
}

/** The two faces, one from each list, whose vectors are most alike. */
export function closestPair(
    vectors: Float32Array,
    d: number,
    a: number[],
    b: number[]
): { a: number; b: number; similarity: number } | null {
    let best: { a: number; b: number; similarity: number } | null = null;
    for (const i of a) {
        for (const j of b) {
            const similarity = dot(vectors, d, i, j);
            if (!best || similarity > best.similarity) best = { a: i, b: j, similarity };
        }
    }
    return best;
}

/** Of `among`, the face whose vector is nearest a centroid. */
export function closestTo(
    vectors: Float32Array,
    d: number,
    centre: Float32Array,
    among: number[]
): { index: number; similarity: number } | null {
    let best: { index: number; similarity: number } | null = null;
    for (const i of among) {
        let similarity = 0;
        for (let k = 0; k < d; k++) similarity += vectors[i * d + k] * centre[k];
        if (!best || similarity > best.similarity) best = { index: i, similarity };
    }
    return best;
}
