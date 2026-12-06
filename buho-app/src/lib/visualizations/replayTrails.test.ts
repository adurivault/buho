import { describe, expect, it } from 'vitest';
import { TRAIL_MAX_SEG } from './dayRaceData';
import {
    GLOW_WIDTH_HEAD,
    TRAIL_WIDTH_HEAD,
    TRAIL_WIDTH_TAIL,
    crowdDimming,
    paintHalos,
    paintTrails,
    type TrailBuffers,
} from './replayTrails';

const SEG = TRAIL_MAX_SEG;
const RGB = new Uint8Array([40, 120, 200]);
const buffers = (): TrailBuffers => ({
    colors: new Uint8Array(SEG * 4),
    widths: new Float32Array(SEG),
});
/** One day's ages, from the dot (0) back to the edge, the rest unused (1). */
function agesFrom(...used: number[]): Float32Array {
    const ages = new Float32Array(SEG).fill(1);
    ages.set(used);
    return ages;
}

describe('paintTrails', () => {
    const ages = agesFrom(0, 0.25, 0.5, 0.75);

    function paint(theme: 'light' | 'dark') {
        const core = buffers();
        const glow = buffers();
        paintTrails(ages, RGB, 1, theme, core, glow);
        return { core, glow };
    }

    it('thins and fades the trail from the dot back', () => {
        const { core, glow } = paint('dark');
        expect(core.widths[0]).toBeCloseTo(TRAIL_WIDTH_HEAD, 5);
        expect(glow.widths[0]).toBeCloseTo(GLOW_WIDTH_HEAD, 5);
        for (let k = 1; k < 4; k++) {
            expect(core.widths[k]).toBeLessThan(core.widths[k - 1]);
            expect(core.colors[k * 4 + 3]).toBeLessThan(core.colors[(k - 1) * 4 + 3]);
            expect(glow.colors[k * 4 + 3]).toBeLessThan(glow.colors[(k - 1) * 4 + 3]);
        }
    });

    it('stops thinning at the tail and leaves the unused slots unseen', () => {
        const { core, glow } = paint('dark');
        expect(core.widths[SEG - 1]).toBeCloseTo(TRAIL_WIDTH_TAIL, 5);
        expect(core.colors[(SEG - 1) * 4 + 3]).toBe(0);
        expect(glow.colors[(SEG - 1) * 4 + 3]).toBe(0);
    });

    it('runs the head hot on the dark theme, toward white, and keeps the band in the day colour', () => {
        const { core, glow } = paint('dark');
        for (let ch = 0; ch < 3; ch++) {
            expect(core.colors[ch]).toBeGreaterThan(RGB[ch]);
            expect(glow.colors[ch]).toBe(RGB[ch]);
        }
        // Cooling down along the trail: by the tail it is the day's own colour.
        expect(core.colors[3 * 4]).toBeLessThan(core.colors[0]);
        expect(core.colors[(SEG - 1) * 4]).toBe(RGB[0]);
    });

    it('keeps the day colour all along on the light theme', () => {
        const { core, glow } = paint('light');
        for (let ch = 0; ch < 3; ch++) expect(core.colors[ch]).toBe(RGB[ch]);
        expect(glow.colors[3]).toBeGreaterThan(0);
    });
});

describe('crowdDimming', () => {
    it('keeps all the light of a few hundred days and halves it for four times as many', () => {
        expect(crowdDimming(1)).toBe(1);
        expect(crowdDimming(300)).toBe(1);
        expect(crowdDimming(1200)).toBeCloseTo(0.5, 5);
    });

    it('never dims below a floor', () => {
        expect(crowdDimming(1e6)).toBeGreaterThan(0.2);
    });
});

describe('paintHalos', () => {
    // A degree a pixel keeps the arithmetic plain.
    const PER_PIXEL = 1;

    function halo(src: number[], dst: number[], ages: Float32Array, theme: 'light' | 'dark') {
        const s = new Float32Array(SEG * 2);
        const d = new Float32Array(SEG * 2);
        s.set(src);
        d.set(dst);
        const colors = new Uint8Array(4);
        paintHalos(s, d, ages, RGB, 1, PER_PIXEL, theme, colors);
        return colors;
    }

    it('lights the halo of a dot on the move, in its day colour', () => {
        const colors = halo([0, 0], [20, 0], agesFrom(0.02), 'dark');
        expect(Array.from(colors.subarray(0, 3))).toEqual(Array.from(RGB));
        expect(colors[3]).toBeGreaterThan(0);
    });

    it('leaves a dot standing still without one', () => {
        expect(halo([5, 5], [5, 5], agesFrom(0.02), 'dark')[3]).toBe(0);
    });

    it('lights it less for a short way than a long one', () => {
        const short = halo([0, 0], [1, 0], agesFrom(0.02), 'dark')[3];
        const long = halo([0, 0], [4, 0], agesFrom(0.02), 'dark')[3];
        expect(short).toBeGreaterThan(0);
        expect(long).toBeGreaterThan(short);
    });

    it('ignores the older part of the trail', () => {
        // Travelled, but over half an hour ago.
        expect(halo([0, 0], [20, 0], agesFrom(0.9), 'dark')[3]).toBe(0);
    });

    it('draws none on the light theme', () => {
        expect(halo([0, 0], [20, 0], agesFrom(0.02), 'light')[3]).toBe(0);
    });
});
