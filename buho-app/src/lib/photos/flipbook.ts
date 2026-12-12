import type { FlipFace } from '#lib/data/queries/photosQueries.ts';

/**
 * What the faces page needs to line faces up: which are large enough to
 * enlarge, and how to draw each one so that every face lands in the same
 * place.
 */

/**
 * The smallest face the flipbook keeps, as a share of the picture's longer
 * side: about 70 pixels across in a 1,000-pixel preview. Smaller ones blur
 * once enlarged, and a flipbook is about watching the face.
 */
export const MIN_FLIP_SIZE = 0.07;

/**
 * Which way Photos' roll turns a face, once drawn on a canvas: measured in the
 * picture's own frame, whose vertical axis points up, so it turns the other
 * way on a screen whose axis points down.
 */
export const ROLL_SIGN = -1;

/**
 * How to draw a face so that every face of the flipbook lands in the same
 * place: its centre at the middle of a square `out` pixels wide, `fill` of it
 * across, and its head levelled. Drawn as translate(out/2, out/2), rotate
 * `angle`, scale `scale`, then the image at (-x, -y).
 */
export interface Alignment {
    /** The face's centre in the image, in pixels from the top left. */
    x: number;
    y: number;
    angle: number;
    scale: number;
}

export function alignFace(
    face: Pick<FlipFace, 'centerX' | 'centerY' | 'size' | 'roll'>,
    width: number,
    height: number,
    out: number,
    fill = 0.42
): Alignment {
    const diameter = Math.max(1e-6, face.size * Math.max(width, height));
    return {
        x: face.centerX * width,
        y: (1 - face.centerY) * height,
        // Turned back by the tilt it has on screen.
        angle: -ROLL_SIGN * (face.roll ?? 0),
        scale: (out * fill) / diameter,
    };
}

/** The item under `x` on a strip `width` wide holding `count` of them side by side. */
export function indexAt(x: number, width: number, count: number): number {
    if (count <= 0 || width <= 0) return 0;
    return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

/** How many faces a blend lays over one another. */
export const BLEND = 15;

/**
 * The faces around `index` to blend into one, `size` of them at most: as
 * many on each side as the ends allow, the face itself in the middle.
 */
export function blendWindow(index: number, count: number, size: number): number[] {
    if (count <= 0) return [];
    const span = Math.max(1, Math.min(size, count));
    const start = Math.min(Math.max(0, index - Math.floor((span - 1) / 2)), count - span);
    return Array.from({ length: span }, (_, i) => start + i);
}
