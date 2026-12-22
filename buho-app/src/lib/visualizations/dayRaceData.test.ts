import { describe, it, expect } from 'vitest';
import {
    buildDayRaceDataset,
    computePercentileBounds,
    sampleDots,
    sampleSources,
    sampleTrails,
    dayOfYearFraction,
    DAY_MINUTES,
    MAX_KEYFRAMES_PER_DAY,
    TRAIL_MAX_SEG,
    TRAIL_STEP_MIN,
    TRAIL_WINDOW_MIN,
    type DayTrack,
} from './dayRaceData';
import { ACTIVITY_OTHER, type DayRaceSegmentRows } from '#lib/data/queries/positionsQueries.ts';
import type { DayRow } from '#lib/data/geo/daysDataset.ts';

const DAY = '2024-01-02';
const ANCHOR = Date.UTC(2024, 0, 2, 4); // the 04:00 anchor of the logical day
const at = (min: number) => ANCHOR + min * 60000;

interface Seg {
    tStart: number; // clock-minutes since 04:00
    tEnd: number;
    lat: number;
    lon: number;
    stationary?: boolean;
    watch?: boolean;
    activity?: number;
}

function mkRows(segs: Seg[]): DayRaceSegmentRows {
    return {
        numRows: segs.length,
        startMs: segs.map((s) => at(s.tStart)),
        endMs: segs.map((s) => at(s.tEnd)),
        lat: segs.map((s) => s.lat),
        lon: segs.map((s) => s.lon),
        isStationary: segs.map((s) => (s.stationary ? 1 : 0)),
        recorder: segs.map((s) => (s.watch ? 1 : 0)),
        // Garmin is the one episodic source; everything else is a Timeline.
        isContinuous: segs.map((s) => (s.watch ? 0 : 1)),
        activity: segs.map((s) => s.activity ?? ACTIVITY_OTHER),
    };
}

function mkDay(day: string, lat: number, lon: number): DayRow {
    return {
        day,
        startPlaceId: '',
        startSemanticType: 'Unknown',
        startLat: lat,
        startLon: lon,
        startCity: 'Paris',
        startCountry: 'France',
        startPlaceKm: 0,
        startFill: 'visit',
        kmTraveled: 0,
        maxDistFromStartKm: 0,
        distinctPlaces: 0,
        visitCount: 0,
        movingMinutes: 0,
        stationaryMinutes: 0,
        segmentCount: 0,
        departureHour: null,
        returnHour: null,
        amplitudeHours: null,
        discoveredNew: false,
    };
}

function track(dataset: ReturnType<typeof buildDayRaceDataset>, day: string): DayTrack {
    const t = dataset.tracks.find((x) => x.day === day);
    if (!t) throw new Error(`no track for ${day}`);
    return t;
}

describe('buildDayRaceDataset', () => {
    it('seeds each track at t=0 with the day record home anchor', () => {
        const ds = buildDayRaceDataset(mkRows([{ tStart: 300, tEnd: 300, lat: 11, lon: 21 }]), [
            mkDay(DAY, 10, 20),
        ]);
        const tr = track(ds, DAY);
        expect(tr.times[0]).toBe(0);
        expect(tr.lats[0]).toBe(10);
        expect(tr.lons[0]).toBe(20);
    });

    /**
     * The anchor is interpolated from the surrounding data and painted in the
     * phone's colour. On a day only the watch saw, that is a guess drawn between
     * two runs, and it showed up as a red dot sitting at nobody's home all
     * morning in an import with no Google Timeline in it at all.
     */
    it('skips the home anchor on a day only an episodic source recorded', () => {
        const ds = buildDayRaceDataset(
            mkRows([{ tStart: 300, tEnd: 300, lat: 11, lon: 21, watch: true }]),
            [mkDay(DAY, 10, 20)]
        );
        const tr = track(ds, DAY);

        expect(tr.times[0]).toBe(300);
        expect([...tr.watch]).toEqual([1]);
    });

    it('still seeds a day the watch only recorded part of', () => {
        const ds = buildDayRaceDataset(
            mkRows([
                { tStart: 300, tEnd: 300, lat: 11, lon: 21, watch: true },
                { tStart: 400, tEnd: 400, lat: 12, lon: 22 },
            ]),
            [mkDay(DAY, 10, 20)]
        );
        const tr = track(ds, DAY);

        expect(tr.times[0]).toBe(0);
        expect([...tr.watch]).toEqual([0, 1, 0]);
    });

    /**
     * Provider precedence is resolved minute by minute, so one day routinely
     * switches to the watch for a recorded activity and back to the phone around
     * it. The flag rides per keyframe, not per day.
     */
    it('records which provider each keyframe came from', () => {
        const ds = buildDayRaceDataset(
            mkRows([
                { tStart: 300, tEnd: 300, lat: 11, lon: 21 },
                { tStart: 400, tEnd: 400, lat: 12, lon: 22, watch: true },
                { tStart: 500, tEnd: 500, lat: 13, lon: 23 },
            ]),
            [mkDay(DAY, 10, 20)]
        );

        // The seed keyframe at t=0 is the home anchor, which nothing recorded.
        expect([...track(ds, DAY).watch]).toEqual([0, 0, 1, 0]);
    });

    it('leaves a day the phone alone recorded unmarked', () => {
        const ds = buildDayRaceDataset(mkRows([{ tStart: 300, tEnd: 300, lat: 11, lon: 21 }]), [
            mkDay(DAY, 10, 20),
        ]);

        expect([...track(ds, DAY).watch]).toEqual([0, 0]);
    });

    it('only builds days present in cityDays', () => {
        const ds = buildDayRaceDataset(mkRows([{ tStart: 300, tEnd: 300, lat: 11, lon: 21 }]), [
            mkDay('2020-05-05', 1, 1),
        ]);
        expect(ds.tracks).toHaveLength(0);
        expect(ds.bounds).toBeNull();
    });

    it('adds a hold pair for a stationary visit (same position at start and end)', () => {
        const ds = buildDayRaceDataset(
            mkRows([{ tStart: 300, tEnd: 600, lat: 11, lon: 21, stationary: true }]),
            [mkDay(DAY, 10, 20)]
        );
        const tr = track(ds, DAY);
        expect(Array.from(tr.times)).toEqual([0, 300, 600]);
        expect(tr.lats[1]).toBe(11);
        expect(tr.lats[2]).toBe(11);
        expect(tr.lons[1]).toBe(21);
        expect(tr.lons[2]).toBe(21);
    });

    it('clamps a visit spilling past the day end to 1440', () => {
        const ds = buildDayRaceDataset(
            mkRows([{ tStart: 1400, tEnd: 2000, lat: 11, lon: 21, stationary: true }]),
            [mkDay(DAY, 10, 20)]
        );
        const tr = track(ds, DAY);
        expect(tr.times[tr.times.length - 1]).toBe(DAY_MINUTES);
    });

    it('flags gapAfter only when Δt exceeds the threshold (45 min)', () => {
        // seed(0), 145, 190, 235 → Δ = 145, 45, 45 → only the first pair is a gap.
        const ds = buildDayRaceDataset(
            mkRows([
                { tStart: 145, tEnd: 145, lat: 11, lon: 21 },
                { tStart: 190, tEnd: 190, lat: 12, lon: 22 },
                { tStart: 235, tEnd: 235, lat: 13, lon: 23 },
            ]),
            [mkDay(DAY, 10, 20)]
        );
        const tr = track(ds, DAY);
        expect(Array.from(tr.times)).toEqual([0, 145, 190, 235]);
        expect(Array.from(tr.gapAfter)).toEqual([1, 0, 0, 0]);
    });

    it('downsamples to the cap while keeping protected keyframes', () => {
        const segs: Seg[] = [];
        for (let i = 1; i <= 500; i++)
            segs.push({ tStart: i * 2, tEnd: i * 2, lat: 10 + i * 1e-4, lon: 20 });
        // One stationary visit whose two protected keyframes must survive.
        segs.push({ tStart: 1200, tEnd: 1300, lat: 99, lon: 99, stationary: true });
        const ds = buildDayRaceDataset(mkRows(segs), [mkDay(DAY, 10, 20)]);
        const tr = track(ds, DAY);
        expect(tr.times.length).toBeLessThanOrEqual(MAX_KEYFRAMES_PER_DAY);
        expect(tr.times[0]).toBe(0); // seed retained
        // The stationary hold pair (lat/lon 99) survived the stride-drop.
        const held = Array.from(tr.lats).filter((v) => v === 99);
        expect(held.length).toBe(2);
    });
});

describe('sampleSources', () => {
    /** A day that runs on the phone, switches to the watch, then switches back. */
    const mixed = () =>
        buildDayRaceDataset(
            mkRows([
                { tStart: 60, tEnd: 60, lat: 11, lon: 21 },
                { tStart: 120, tEnd: 120, lat: 12, lon: 22, watch: true },
                { tStart: 180, tEnd: 180, lat: 13, lon: 23, watch: true },
                { tStart: 240, tEnd: 240, lat: 14, lon: 24 },
            ]),
            [mkDay(DAY, 10, 20)]
        ).tracks;

    it('follows the provider the dot is travelling on', () => {
        const tracks = mixed();
        const out = new Uint8Array(1);

        // Before the activity: the phone.
        sampleSources(tracks, 90, out);
        expect(out[0]).toBe(0);
        // Inside it: the watch.
        sampleSources(tracks, 150, out);
        expect(out[0]).toBe(1);
        // After it: the phone again.
        sampleSources(tracks, 300, out);
        expect(out[0]).toBe(0);
    });

    /**
     * The value is the keyframe travelled *from*, so a stretch keeps its provider
     * for its whole length rather than flipping halfway across.
     */
    it('holds a provider for the whole stretch it covers', () => {
        const tracks = mixed();
        const out = new Uint8Array(1);

        sampleSources(tracks, 120, out);
        expect(out[0]).toBe(1);
        sampleSources(tracks, 179, out);
        expect(out[0]).toBe(1);
    });

    it('clamps outside the day', () => {
        const tracks = mixed();
        const out = new Uint8Array(1);

        sampleSources(tracks, -10, out);
        expect(out[0]).toBe(0);
        sampleSources(tracks, DAY_MINUTES + 10, out);
        expect(out[0]).toBe(0);
    });
});

describe('sampleDots', () => {
    // seed(0) → 300 (gap) → 320: hold across the seed→300 gap, lerp 300→320.
    const ds = buildDayRaceDataset(
        mkRows([
            { tStart: 300, tEnd: 300, lat: 11, lon: 21 },
            { tStart: 320, tEnd: 320, lat: 12, lon: 22 },
        ]),
        [mkDay(DAY, 10, 20)]
    );

    it('holds at the seed before the first real keyframe', () => {
        const out = new Float32Array(2);
        sampleDots(ds.tracks, 100, out);
        expect(out[0]).toBeCloseTo(20, 5); // lon
        expect(out[1]).toBeCloseTo(10, 5); // lat
    });

    it('lerps within a non-gap interval', () => {
        const out = new Float32Array(2);
        sampleDots(ds.tracks, 310, out);
        expect(out[0]).toBeCloseTo(21.5, 5);
        expect(out[1]).toBeCloseTo(11.5, 5);
    });

    it('holds at the last keyframe after the end', () => {
        const out = new Float32Array(2);
        sampleDots(ds.tracks, 1000, out);
        expect(out[0]).toBeCloseTo(22, 5);
        expect(out[1]).toBeCloseTo(12, 5);
    });
});

describe('sampleTrails', () => {
    // Clean multi-keyframe path (Δ 20 min < window), plus the seed→first gap.
    // times ≈ [0, 100, 120, 140], gapAfter ≈ [1, 0, 0]. The dot moves 1/20 of a
    // degree a minute on each axis.
    const ds = buildDayRaceDataset(
        mkRows([
            { tStart: 100, tEnd: 100, lat: 11, lon: 21 },
            { tStart: 120, tEnd: 120, lat: 12, lon: 22 },
            { tStart: 140, tEnd: 140, lat: 13, lon: 23 },
        ]),
        [mkDay(DAY, 10, 20)]
    );
    const seg = TRAIL_MAX_SEG;
    const buf = (n: number) => new Float32Array(n * seg * 2);
    const abuf = (n: number) => new Float32Array(n * seg);

    function sample(t: number) {
        const src = buf(1);
        const dst = buf(1);
        const ages = abuf(1);
        sampleTrails(ds.tracks, t, src, dst, ages);
        // The slots in use: a collapsed one is aged 1.
        let used = 0;
        while (used < seg && ages[used] < 1) used++;
        return { src, dst, ages, used };
    }

    it('draws one continuous path from the dot back, through the real keyframes', () => {
        const { src, dst, used } = sample(130);
        // The dot is halfway from the keyframe at 120 to 140; the window's edge
        // falls on the 100 → 120 stretch.
        expect(130 - TRAIL_WINDOW_MIN).toBeGreaterThanOrEqual(100);
        expect(130 - TRAIL_WINDOW_MIN).toBeLessThan(120);
        expect(dst[0]).toBeCloseTo(22.5, 5);
        expect(dst[1]).toBeCloseTo(12.5, 5);
        for (let k = 1; k < used; k++) {
            expect(dst[k * 2]).toBeCloseTo(src[(k - 1) * 2], 5);
            expect(dst[k * 2 + 1]).toBeCloseTo(src[(k - 1) * 2 + 1], 5);
        }
        const vertices = Array.from({ length: used }, (_, k) => src[k * 2]);
        expect(vertices.some((lon) => Math.abs(lon - 22) < 1e-5)).toBe(true); // kf@120
        // The tail stops at the window's edge.
        expect(src[(used - 1) * 2]).toBeCloseTo(21 + (130 - TRAIL_WINDOW_MIN - 100) / 20, 5);
    });

    it("cuts each stretch on the clock's marks, so no segment spans more than a step", () => {
        const { src, dst, used } = sample(130);
        // The first cut is the last mark before the dot, on the 120 → 140 stretch.
        const mark = (Math.ceil(130 / TRAIL_STEP_MIN) - 1) * TRAIL_STEP_MIN;
        expect(mark).toBeGreaterThan(120);
        expect(src[0]).toBeCloseTo(22 + (mark - 120) / 20, 5);
        // One segment per mark crossed, give or take the keyframe and the edge.
        expect(used).toBeGreaterThanOrEqual(Math.floor(TRAIL_WINDOW_MIN / TRAIL_STEP_MIN));
        expect(used).toBeLessThanOrEqual(Math.ceil(TRAIL_WINDOW_MIN / TRAIL_STEP_MIN) + 2);
        for (let k = 0; k < used; k++) {
            expect(Math.abs(dst[k * 2] - src[k * 2])).toBeLessThanOrEqual(
                TRAIL_STEP_MIN / 20 + 1e-5
            );
        }
    });

    it('keeps its cuts in place as the clock moves on', () => {
        // Two moments between the same two marks, past the keyframe at 120.
        const mark = Math.ceil(125 / TRAIL_STEP_MIN) * TRAIL_STEP_MIN;
        const before = sample(mark + 0.2 * TRAIL_STEP_MIN);
        const after = sample(mark + 0.8 * TRAIL_STEP_MIN);
        // The vertex on the mark holds still while the dot moves on.
        expect(before.src[0]).toBeCloseTo(after.src[0], 5);
        expect(before.src[1]).toBeCloseTo(after.src[1], 5);
        expect(after.dst[0]).toBeGreaterThan(before.dst[0]);
    });

    it('stops at a gap instead of drawing the teleport back to the seed', () => {
        // t=110 sits in the non-gap 100→120 interval; the 0→100 interval is a gap,
        // so the trail must begin where the dot landed (kf@100), never at the seed.
        const { src, used } = sample(110);
        expect(src[(used - 1) * 2]).toBeCloseTo(21, 5); // kf@100
        expect(src[(used - 1) * 2 + 1]).toBeCloseTo(11, 5);
        // No vertex is the seed home (20, 10).
        for (let k = 0; k < seg; k++) {
            expect(src[k * 2]).not.toBeCloseTo(20, 3);
        }
    });

    it('ages each segment from the dot back and collapses the unused slots', () => {
        const { src, dst, ages, used } = sample(130);
        expect(ages[0]).toBeGreaterThan(0);
        for (let k = 1; k < used; k++) expect(ages[k]).toBeGreaterThan(ages[k - 1]);
        expect(ages[used - 1]).toBeLessThan(1);
        expect(ages[seg - 1]).toBe(1);
        expect(src[(seg - 1) * 2]).toBe(dst[(seg - 1) * 2]); // a point
    });

    it('leaves a stretch where the dot stood still uncut', () => {
        const still = buildDayRaceDataset(
            mkRows([
                { tStart: 100, tEnd: 100, lat: 11, lon: 21 },
                { tStart: 120, tEnd: 120, lat: 11, lon: 21 },
            ]),
            [mkDay(DAY, 10, 20)]
        );
        const ages = abuf(1);
        sampleTrails(still.tracks, 115, buf(1), buf(1), ages);
        // 115 → 100: two keyframes' worth, not one per mark.
        expect(ages.filter((a) => a < 1).length).toBeLessThanOrEqual(2);
    });

    it('does not reach back past the trail window', () => {
        // The window ends at t - TRAIL_WINDOW_MIN; with a step of 20 min the kf at
        // exactly the lower edge is the deepest real vertex reached.
        const { src } = sample(100 + TRAIL_WINDOW_MIN);
        for (let k = 0; k < seg; k++) expect(src[k * 2]).toBeGreaterThanOrEqual(21 - 1e-6);
    });

    it('fills the whole buffer for every track without throwing', () => {
        const n = ds.tracks.length;
        expect(() => sampleTrails(ds.tracks, 500, buf(n), buf(n), abuf(n))).not.toThrow();
    });
});

describe('dayOfYearFraction', () => {
    it('is 0 on Jan 1 and 1 on Dec 31', () => {
        expect(dayOfYearFraction('2024-01-01')).toBe(0);
        expect(dayOfYearFraction('2024-12-31')).toBeCloseTo(1, 5);
    });

    it('reaches roughly mid-year at the start of July', () => {
        expect(dayOfYearFraction('2023-07-02')).toBeCloseTo(0.5, 1);
    });
});

describe('computePercentileBounds', () => {
    it('returns null with no points', () => {
        expect(computePercentileBounds([])).toBeNull();
    });

    it('excludes outliers via the 2nd/98th percentile', () => {
        const n = 100;
        const times = new Float32Array(n);
        const lats = new Float32Array(n);
        const lons = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            times[i] = i;
            lats[i] = 48 + i * 1e-4;
            lons[i] = 2 + i * 1e-4;
        }
        lons[n - 1] = 50; // a single travel-day outlier
        lats[n - 1] = 60;
        const tr: DayTrack = {
            day: DAY,
            times,
            lats,
            lons,
            gapAfter: new Uint8Array(n),
            watch: new Uint8Array(n),
        };
        const bounds = computePercentileBounds([tr]);
        expect(bounds).not.toBeNull();
        const [[, minLat], [maxLon, maxLat]] = bounds!;
        expect(maxLon).toBeLessThan(10);
        expect(maxLat).toBeLessThan(50);
        expect(minLat).toBeGreaterThan(40);
    });
});
