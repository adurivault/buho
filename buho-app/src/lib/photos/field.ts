/**
 * Laying every photo out on a grid by two of its scores, one photo a tile.
 *
 * Plotted as they are, photos with the same two scores would land on the same
 * spot. So each score becomes a rank first — equal values sit side by side
 * instead of on top of each other — and then each photo takes the free tile
 * nearest to where its two ranks point, the most extreme first, so the
 * corners stay true and the crowded middle shifts a tile or two. A few more
 * tiles than photos (`slack`) keep anyone from being pushed far.
 *
 * Pure: no DOM.
 */

export interface FieldLayout {
    cols: number;
    rows: number;
    /** Tile (row-major) → index of the photo in it, or -1. */
    photoAt: Int32Array;
    /** Photo index → its tile. */
    tileOf: Int32Array;
}

/** Each value's rank as a fraction in (0, 1); ties keep their order. */
export function ranks(values: ArrayLike<number>): Float64Array {
    const n = values.length;
    const order = Array.from({ length: n }, (_, i) => i).sort(
        (a, b) => values[a] - values[b] || a - b
    );
    const out = new Float64Array(n);
    order.forEach((index, rank) => (out[index] = (rank + 0.5) / n));
    return out;
}

/**
 * The grid for `n` photos with room to spare, shaped like the box it is drawn
 * in (`aspect` = width / height).
 */
export function gridFor(n: number, aspect: number, slack = 1.2): { cols: number; rows: number } {
    const tiles = Math.max(1, Math.ceil(n * slack));
    const cols = Math.max(1, Math.round(Math.sqrt(tiles * Math.max(0.1, aspect))));
    return { cols, rows: Math.max(1, Math.ceil(tiles / cols)) };
}

export function layoutField(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    aspect: number,
    slack = 1.2
): FieldLayout {
    const n = xs.length;
    const { cols, rows } = gridFor(n, aspect, slack);
    const photoAt = new Int32Array(cols * rows).fill(-1);
    const tileOf = new Int32Array(n).fill(-1);
    const rx = ranks(xs);
    const ry = ranks(ys);

    // Where each photo would like to be, in tile units (row 0 at the top, so
    // the highest score of the vertical axis is up).
    const tx = Float64Array.from(rx, (r) => r * cols - 0.5);
    const ty = Float64Array.from(ry, (r) => (1 - r) * rows - 0.5);
    const order = Array.from({ length: n }, (_, i) => i).sort(
        (a, b) =>
            Math.hypot(rx[b] - 0.5, ry[b] - 0.5) - Math.hypot(rx[a] - 0.5, ry[a] - 0.5) || a - b
    );

    for (const i of order) {
        const cx = Math.min(cols - 1, Math.max(0, Math.round(tx[i])));
        const cy = Math.min(rows - 1, Math.max(0, Math.round(ty[i])));
        let best = -1;
        let bestDistance = Infinity;
        let foundAt = -1;
        // Rings of growing radius around the wanted tile; one ring past the
        // first free tile, since a tile on it can still be nearer.
        for (let r = 0; r < Math.max(cols, rows); r++) {
            if (foundAt !== -1 && r > foundAt + 1) break;
            for (let y = cy - r; y <= cy + r; y++) {
                if (y < 0 || y >= rows) continue;
                const edge = y === cy - r || y === cy + r;
                for (let x = cx - r; x <= cx + r; x += edge ? 1 : 2 * r || 1) {
                    if (x < 0 || x >= cols) continue;
                    const tile = y * cols + x;
                    if (photoAt[tile] !== -1) continue;
                    const distance = (x - tx[i]) ** 2 + (y - ty[i]) ** 2;
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = tile;
                        if (foundAt === -1) foundAt = r;
                    }
                }
            }
        }
        if (best !== -1) {
            photoAt[best] = i;
            tileOf[i] = best;
        }
    }
    return { cols, rows, photoAt, tileOf };
}
