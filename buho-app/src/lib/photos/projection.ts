/**
 * Drawing the faces' arrangement on a canvas, flat or in space: where the
 * cloud sits in the box, and where a point lands once the cloud is turned
 * and seen in perspective. Positions are x, y, z per face; a flat map has
 * z = 0 everywhere and is never turned.
 *
 * Pure: no DOM.
 */

export interface Fit {
    /** The cloud's centre, put at the middle of the box. */
    cx: number;
    cy: number;
    cz: number;
    /** Pixels per unit. */
    scale: number;
    width: number;
    height: number;
    /** How far the eye is from the centre, in units; 0 for no perspective. */
    eye: number;
}

export interface View {
    /** A turn about the upright axis, and a tilt about the level one, in radians. */
    yaw: number;
    pitch: number;
}

const quantile = (sorted: Float32Array, q: number) => sorted[Math.round(q * (sorted.length - 1))];

/**
 * A flat map's frame: one scale for both axes, so distances stay true, on all
 * but the 1% furthest out on each side — a few strays would shrink everyone
 * else to a speck.
 */
export function fitFlat(
    positions: Float32Array,
    n: number,
    width: number,
    height: number,
    pad: number
): Fit {
    const xs = Float32Array.from({ length: n }, (_, i) => positions[i * 3]).sort();
    const ys = Float32Array.from({ length: n }, (_, i) => positions[i * 3 + 1]).sort();
    const [x0, x1, y0, y1] = [
        quantile(xs, 0.01),
        quantile(xs, 0.99),
        quantile(ys, 0.01),
        quantile(ys, 0.99),
    ];
    return {
        cx: (x0 + x1) / 2,
        cy: (y0 + y1) / 2,
        cz: 0,
        scale: Math.min((width - 2 * pad) / (x1 - x0 || 1), (height - 2 * pad) / (y1 - y0 || 1)),
        width,
        height,
        eye: 0,
    };
}

/**
 * A space's frame: whichever way it is turned, the ball holding nine points
 * in ten fits the box, seen from four times its radius — the few strays
 * beyond sit on the edge, where they would otherwise shrink the cloud to its
 * middle.
 */
export function fitSpace(
    positions: Float32Array,
    n: number,
    width: number,
    height: number,
    pad: number
): Fit {
    let [cx, cy, cz] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
        cx += positions[i * 3] / n;
        cy += positions[i * 3 + 1] / n;
        cz += positions[i * 3 + 2] / n;
    }
    const distances = Float32Array.from({ length: n }, (_, i) =>
        Math.hypot(positions[i * 3] - cx, positions[i * 3 + 1] - cy, positions[i * 3 + 2] - cz)
    ).sort();
    const radius = Math.max(1e-6, quantile(distances, 0.9));
    // A point at the front looks a third larger than at the centre: shrink to fit.
    const eye = 4 * radius;
    const nearest = eye / (eye - radius);
    return {
        cx,
        cy,
        cz,
        scale: (Math.min(width, height) / 2 - pad) / (radius * nearest),
        width,
        height,
        eye,
    };
}

export interface Projected {
    x: number;
    y: number;
    /** Towards the eye is positive. */
    depth: number;
    /** How much larger the point looks for being near: 1 at the centre's depth. */
    grow: number;
}

/** Where a point lands on screen once turned by `view` and seen from the fit's eye. */
export function project(x: number, y: number, z: number, view: View, fit: Fit): Projected {
    const dx = x - fit.cx;
    const dy = y - fit.cy;
    const dz = z - fit.cz;
    const cosYaw = Math.cos(view.yaw);
    const sinYaw = Math.sin(view.yaw);
    const x1 = dx * cosYaw + dz * sinYaw;
    const z1 = -dx * sinYaw + dz * cosYaw;
    const cosPitch = Math.cos(view.pitch);
    const sinPitch = Math.sin(view.pitch);
    const y2 = dy * cosPitch - z1 * sinPitch;
    const z2 = dy * sinPitch + z1 * cosPitch;
    const grow = fit.eye > 0 ? fit.eye / Math.max(fit.eye * 0.1, fit.eye - z2) : 1;
    return {
        x: fit.width / 2 + x1 * fit.scale * grow,
        y: fit.height / 2 + y2 * fit.scale * grow,
        depth: z2,
        grow,
    };
}

/** x, y per face made x, y, z, flat on z = 0; x, y, z kept as they are. */
export function toSpace(positions: Float32Array, n: number): Float32Array {
    if (positions.length === n * 3) return positions;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        out[i * 3] = positions[i * 2];
        out[i * 3 + 1] = positions[i * 2 + 1];
    }
    return out;
}

/** x, y, z per face made x, y: the first two coordinates. */
export function toFlat(positions: Float32Array, n: number): Float32Array {
    if (positions.length === n * 2) return positions;
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
        out[i * 2] = positions[i * 3];
        out[i * 2 + 1] = positions[i * 3 + 1];
    }
    return out;
}
