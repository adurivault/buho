/**
 * How the replay paints a trail: as a comet. The trail thins and fades from
 * the dot back to the window's edge. On the dark theme it also glows — a wide,
 * faint band under it, whose light adds up where days share a road, so the
 * routes taken most often light up — its first minutes run hot, toward white,
 * and a moving dot carries a soft halo. The light theme keeps the thinning and
 * the band in plain alpha: added light would only wash out toward white there.
 *
 * Pure: the colours and widths go into the buffers the map passes in, from the
 * ages `sampleTrails` wrote.
 */
import type { Theme } from '#lib/stores/themeStore.svelte.ts';
import { TRAIL_MAX_SEG } from './dayRaceData';

// The trail's width in pixels, at the dot and at the window's edge. deck.gl's
// lines break up below a pixel, so the tail stops thinning there and fades out.
export const TRAIL_WIDTH_HEAD = 3;
export const TRAIL_WIDTH_TAIL = 0.8;
// The band under it.
export const GLOW_WIDTH_HEAD = 10;
export const GLOW_WIDTH_TAIL = 2;

/** Per theme: the trail's alpha at the dot, the band's, and how hot the head runs. */
const LOOK: Record<Theme, { core: number; glow: number; heat: number }> = {
    // Faint, as it adds up: ten days down one road make it ten times brighter.
    dark: { core: 0.75, glow: 0.07, heat: 0.55 },
    light: { core: 0.85, glow: 0.06, heat: 0 },
};

// Up to this many days, each adds all of its light.
const CROWD_DAYS = 300;
const CROWD_FLOOR = 0.25;

/**
 * The share of its light each of `tracks` days adds on the dark theme: all of
 * it up to a few hundred days, less beyond — four times the days, half the
 * light each — so years of the same commute make a bright road, not a white
 * smear. In plain alpha, on the light theme, a crowd only tends to its colour.
 */
export function crowdDimming(tracks: number): number {
    return tracks <= CROWD_DAYS ? 1 : Math.max(CROWD_FLOOR, Math.sqrt(CROWD_DAYS / tracks));
}

/** A trail layer's per-segment buffers. */
export interface TrailBuffers {
    colors: Uint8Array;
    widths: Float32Array;
}

/**
 * The trail and its band for `tracks` days, from each segment's age and its
 * day's colour (`trackRgb`, 3 per day).
 */
export function paintTrails(
    ages: Float32Array,
    trackRgb: ArrayLike<number>,
    tracks: number,
    theme: Theme,
    core: TrailBuffers,
    glow: TrailBuffers
): void {
    const look = LOOK[theme];
    const coreA = look.core * 255;
    const glowA = look.glow * (theme === 'dark' ? crowdDimming(tracks) : 1) * 255;
    for (let i = 0; i < tracks; i++) {
        const r = trackRgb[i * 3];
        const g = trackRgb[i * 3 + 1];
        const b = trackRgb[i * 3 + 2];
        for (let k = 0; k < TRAIL_MAX_SEG; k++) {
            const s = i * TRAIL_MAX_SEG + k;
            const f = 1 - ages[s];
            const c = s * 4;
            // The head's colour leans toward white over the first minutes.
            const hot = look.heat * f * f * f * f;
            core.colors[c] = r + (255 - r) * hot;
            core.colors[c + 1] = g + (255 - g) * hot;
            core.colors[c + 2] = b + (255 - b) * hot;
            core.colors[c + 3] = coreA * f;
            core.widths[s] = TRAIL_WIDTH_TAIL + (TRAIL_WIDTH_HEAD - TRAIL_WIDTH_TAIL) * f;
            glow.colors[c] = r;
            glow.colors[c + 1] = g;
            glow.colors[c + 2] = b;
            glow.colors[c + 3] = glowA * f * f;
            glow.widths[s] = GLOW_WIDTH_TAIL + (GLOW_WIDTH_HEAD - GLOW_WIDTH_TAIL) * f;
        }
    }
}

// The halo's alpha at its centre, on the dark theme. The light one has none.
const HALO_ALPHA = 0.45;
// How far back the halo looks to tell a dot is moving, as a share of the trail.
const HALO_LOOKBACK = 1 / 6;
// The path covered over that look-back, in pixels, that lights the halo fully.
const HALO_FULL_PX = 8;

/**
 * The halo around each dot, in its day's colour, lit by how far the dot has
 * just travelled on screen: a dot standing still has none, so the hundreds of
 * days asleep at home do not pile up into one glare. Laid over the dot, it
 * makes the comet's head its brightest point. The distance weighs each
 * segment down with its age, so it grows and fades smoothly as the trail's cuts
 * move on. `perPixel` is degrees per pixel at the map's zoom.
 */
export function paintHalos(
    src: Float32Array,
    dst: Float32Array,
    ages: Float32Array,
    trackRgb: ArrayLike<number>,
    tracks: number,
    perPixel: number,
    theme: Theme,
    colors: Uint8Array
): void {
    const alpha = theme === 'dark' ? HALO_ALPHA * crowdDimming(tracks) * 255 : 0;
    for (let i = 0; i < tracks; i++) {
        let px = 0;
        if (alpha && perPixel > 0) {
            for (let k = 0; k < TRAIL_MAX_SEG; k++) {
                const s = i * TRAIL_MAX_SEG + k;
                const weight = 1 - ages[s] / HALO_LOOKBACK;
                if (weight <= 0) break;
                const dx = dst[s * 2] - src[s * 2];
                const dy = dst[s * 2 + 1] - src[s * 2 + 1];
                px += (Math.hypot(dx, dy) / perPixel) * weight;
            }
        }
        const c = i * 4;
        colors[c] = trackRgb[i * 3];
        colors[c + 1] = trackRgb[i * 3 + 1];
        colors[c + 2] = trackRgb[i * 3 + 2];
        colors[c + 3] = alpha * Math.min(1, px / HALO_FULL_PX);
    }
}

/**
 * deck.gl parameters that add a layer's light to what is under it instead of
 * covering it (WebGL: colour straight, not premultiplied). Alpha adds up too,
 * so the canvas stays valid to lay over the basemap.
 */
export const ADDITIVE_BLEND = {
    blend: true,
    blendColorOperation: 'add',
    blendColorSrcFactor: 'src-alpha',
    blendColorDstFactor: 'one',
    blendAlphaOperation: 'add',
    blendAlphaSrcFactor: 'one',
    blendAlphaDstFactor: 'one',
} as const;
