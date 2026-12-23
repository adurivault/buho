import { describe, expect, test } from 'vitest';
import type { DayTrack } from '#lib/visualizations/dayRaceData.ts';
import {
    BUBBLE_ASPECT,
    BUBBLE_MAX_PX,
    BUBBLE_MIN_PX,
    bubbleAt,
    buildReplay,
    buildSleep,
    countUpTo,
    DEFAULT_SPEED,
    degreesPerPixel,
    eventWindow,
    exportMultiplier,
    minutesPerMs,
    REPLAY_SPEEDS,
    speedDescription,
    speedLabel,
    ICON_PX,
    DRIFT_PX,
    iconAt,
    KIND_LAYER,
    MARK_MAX_MINUTES,
    MARK_MS,
    markLife,
    REPLAY_KIND,
    sampleAsleep,
    sparkAt,
    markAngle,
    writeSpark,
    type ReplayEventRows,
} from './replay';

/** A day that leaves (0, 0) at 08:00 and is at (1, 2) by 09:00 (clock minutes 240 → 300). */
function track(day: string): DayTrack {
    return {
        day,
        times: Float32Array.from([0, 240, 300, 1440]),
        lons: Float32Array.from([0, 0, 1, 1]),
        lats: Float32Array.from([0, 0, 2, 2]),
        gapAfter: new Uint8Array(4),
        watch: new Uint8Array(4),
    };
}

/** Epoch ms of a naive wall-clock time. */
const at = (iso: string) => Date.parse(`${iso}Z`);

function rows(events: [string, number][]): ReplayEventRows {
    return {
        numRows: events.length,
        ms: events.map(([iso]) => at(iso)),
        kind: events.map(([, kind]) => kind),
    };
}

describe('buildReplay', () => {
    test('leaves each event where its day was at that minute', () => {
        const { events } = buildReplay(
            [track('2024-03-01')],
            rows([['2024-03-01T08:30:00', REPLAY_KIND.sent]])
        );
        expect(events.count).toBe(1);
        expect(events.minute[0]).toBeCloseTo(270);
        expect(events.lon[0]).toBeCloseTo(0.5);
        expect(events.lat[0]).toBeCloseTo(1);
        expect(events.kind[0]).toBe(REPLAY_KIND.sent);
    });

    test('orders events by clock minute across days', () => {
        const { events } = buildReplay(
            [track('2024-03-01'), track('2024-03-02')],
            rows([
                ['2024-03-01T20:00:00', REPLAY_KIND.received],
                ['2024-03-02T09:00:00', REPLAY_KIND.activity],
            ])
        );
        expect(Array.from(events.kind)).toEqual([REPLAY_KIND.activity, REPLAY_KIND.received]);
        expect(Array.from(events.minute)).toEqual([300, 960]);
    });

    test('keeps a night with the evening before it, and drops days with no track', () => {
        const { events } = buildReplay(
            [track('2024-03-01')],
            rows([
                ['2024-03-02T02:00:00', REPLAY_KIND.sent],
                ['2024-03-05T12:00:00', REPLAY_KIND.sent],
            ])
        );
        expect(events.count).toBe(1);
        expect(events.minute[0]).toBe(22 * 60);
    });

    test('ignores kinds it does not know', () => {
        const { events } = buildReplay([track('2024-03-01')], rows([['2024-03-01T10:00:00', 9]]));
        expect(events.count).toBe(0);
    });

    test('counts each layer per quarter-hour', () => {
        const { minutes, quarters } = buildReplay(
            [track('2024-03-01')],
            rows([
                ['2024-03-01T04:05:00', REPLAY_KIND.sent],
                ['2024-03-01T04:10:00', REPLAY_KIND.received],
                ['2024-03-01T04:20:00', REPLAY_KIND.play],
                ['2024-03-01T05:00:00', REPLAY_KIND.activity],
            ])
        );
        expect(quarters.messages[0]).toBe(2);
        expect(quarters.listening[1]).toBe(1);
        expect(quarters.activity[4]).toBe(1);
        expect(Array.from(minutes.messages)).toEqual([5, 10]);
        expect(minutes.listening.length).toBe(1);
    });
});

describe('windows', () => {
    const minutes = Float32Array.from([10, 20, 20, 30]);

    test('count what happened up to a minute', () => {
        expect(countUpTo(minutes, 5)).toBe(0);
        expect(countUpTo(minutes, 20)).toBe(3);
        expect(countUpTo(minutes, 99)).toBe(4);
    });

    test('take what happened after `from`, up to `to`', () => {
        expect(eventWindow(minutes, 10, 20)).toEqual([1, 3]);
        expect(eventWindow(minutes, 30, 40)).toEqual([4, 4]);
    });
});

describe('marks', () => {
    test('last a fixed real time, up to a cap in clock minutes', () => {
        expect(markLife(0.01)).toBeCloseTo(MARK_MS * 0.01);
        expect(markLife(1)).toBe(MARK_MAX_MINUTES);
    });

    test('a message sent leaves to the right, growing, and fades', () => {
        const start = bubbleAt(true, 0);
        const end = bubbleAt(true, 1);
        expect(start.size).toBe(BUBBLE_MIN_PX);
        expect(end.size).toBe(BUBBLE_MAX_PX);
        expect(start.alpha).toBe(1);
        expect(end.alpha).toBe(0);
        // Clear of the spot from the start, and further right by the end.
        expect(start.dx - (start.size * BUBBLE_ASPECT) / 2).toBeGreaterThan(0);
        expect(end.dx).toBeGreaterThan(start.dx);
        // Sits just above the spot.
        expect(start.dy).toBeLessThan(0);
    });

    test('a message received comes in from the left, shrinking, brightest as it lands', () => {
        const start = bubbleAt(false, 0);
        const landing = bubbleAt(false, 0.7);
        const end = bubbleAt(false, 1);
        expect(start.size).toBe(BUBBLE_MAX_PX);
        expect(end.size).toBe(BUBBLE_MIN_PX);
        expect(start.alpha).toBe(0);
        expect(landing.alpha).toBeCloseTo(1);
        expect(end.alpha).toBe(0);
        expect(start.dx).toBeLessThan(landing.dx);
        expect(end.dx + (end.size * BUBBLE_ASPECT) / 2).toBeLessThan(0);
    });

    test('a pictogram (a note, a Google sign) pops up, then fades', () => {
        expect(iconAt(0, 0).size).toBeLessThan(ICON_PX);
        expect(iconAt(0.5, 0).size).toBeCloseTo(ICON_PX);
        expect(iconAt(1, 0).alpha).toBe(0);
    });

    test('a pictogram leaves at its angle and drifts a little further out', () => {
        const east = iconAt(0.1, 0);
        expect(east.dx).toBeGreaterThan(0);
        expect(east.dy).toBeCloseTo(0);
        const south = iconAt(0.1, Math.PI / 2);
        expect(south.dy).toBeGreaterThan(0);
        expect(south.dx).toBeCloseTo(0);
        const drift = iconAt(1, 0).dx - iconAt(0.25, 0).dx;
        expect(drift).toBeGreaterThan(0);
        expect(drift).toBeLessThanOrEqual(DRIFT_PX);
        // A spark starts on the spot and drifts the same way.
        expect(sparkAt(0, 0).dx).toBe(0);
        expect(sparkAt(1, Math.PI).dx).toBeCloseTo(-DRIFT_PX);
    });

    test('a spark drawn off the spot moves its strokes with it', () => {
        const src = new Float32Array(8);
        const dst = new Float32Array(8);
        writeSpark(2, 0, 4, 0, 1, 2, 0.5, src, dst, 0);
        let lon = 0;
        for (let q = 0; q < 4; q++) lon += src[q * 2];
        // Four pixels east, half a degree each.
        expect(lon / 4).toBeCloseTo(4);
    });

    test('every Google service draws in the activity colour', () => {
        for (const kind of [REPLAY_KIND.search, REPLAY_KIND.youtube, REPLAY_KIND.maps]) {
            expect(KIND_LAYER[kind]).toBe('activity');
        }
    });

    test('a spark flies out and fades', () => {
        expect(sparkAt(1, 0).inner).toBeGreaterThan(sparkAt(0, 0).inner);
        expect(sparkAt(1, 0).alpha).toBe(0);
    });

    test('a spark draws four strokes, symmetric about its point', () => {
        const src = new Float32Array(8);
        const dst = new Float32Array(8);
        writeSpark(2, 0, 0, 0, 1, 2, 0.5, src, dst, 0);
        let lon = 0;
        let lat = 0;
        for (let q = 0; q < 4; q++) {
            lon += src[q * 2] - 2;
            lat += src[q * 2 + 1];
            expect(Math.hypot(dst[q * 2] - 2, dst[q * 2 + 1])).toBeCloseTo(1);
        }
        expect(lon).toBeCloseTo(0);
        expect(lat).toBeCloseTo(0);
    });

    test('each event gets its own angle, the same every time', () => {
        const angles = Array.from({ length: 50 }, (_, i) => markAngle(i));
        expect(new Set(angles.map((a) => a.toFixed(3))).size).toBe(50);
        for (const a of angles) {
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThan(2 * Math.PI);
        }
        expect(markAngle(7)).toBe(angles[7]);
    });

    test('a pixel spans half as many degrees one zoom level in', () => {
        expect(degreesPerPixel(1)).toBeCloseTo(degreesPerPixel(0) / 2);
    });
});

describe('speeds', () => {
    test('run from real time up, each faster than the last, the default among them', () => {
        expect(REPLAY_SPEEDS[0]).toBe(1);
        for (let i = 1; i < REPLAY_SPEEDS.length; i++) {
            expect(REPLAY_SPEEDS[i]).toBeGreaterThan(REPLAY_SPEEDS[i - 1]);
        }
        expect(REPLAY_SPEEDS).toContain(DEFAULT_SPEED);
    });

    test('real time plays one clock minute a minute', () => {
        expect(minutesPerMs(1) * 60_000).toBe(1);
        expect(minutesPerMs(3600) * 1000).toBe(60);
    });

    test("reckon the export's pace from the day race's: a day in 90 s is 1×", () => {
        expect(exportMultiplier((24 * 3600) / 90)).toBeCloseTo(1);
        expect(exportMultiplier(1)).toBeLessThan(0.01);
    });

    test('read as the clock time one second plays', () => {
        expect(speedLabel(1)).toBe('Real time');
        expect(speedLabel(10)).toBe('10 s/s');
        expect(speedLabel(300)).toBe('5 min/s');
        expect(speedLabel(3600)).toBe('1 h/s');
        expect(speedDescription(1)).toBe('Real time');
        expect(speedDescription(60)).toBe('1 minute per second');
        expect(speedDescription(7200)).toBe('2 hours per second');
    });
});

describe('buildSleep', () => {
    const tracks = [track('2024-03-01'), track('2024-03-02')];

    test('cuts a night at 04:00, between the day it began on and the one it ended on', () => {
        // From 23:00 on the 1st to 07:00 on the 2nd.
        const sleep = buildSleep(tracks, [
            { date: '2024-03-02', start: -60, end: 420, slept: 460 },
        ]);

        expect(sleep && [...sleep.track]).toEqual([0, 1]);
        expect(sleep && [...sleep.from]).toEqual([1140, 0]);
        expect(sleep && [...sleep.to]).toEqual([1440, 180]);
        expect(sleep?.days).toBe(2);
    });

    test('says which days are asleep, and what share of them at each hour', () => {
        const sleep = buildSleep(tracks, [
            { date: '2024-03-02', start: -60, end: 420, slept: 460 },
            { date: '2024-03-01', start: 0, end: 480, slept: 460 },
        ])!;
        const out = new Uint8Array(2);

        // 05:00: both. 07:30: only the 1st, until eight.
        expect(sampleAsleep(sleep, 60, out)).toBe(2);
        expect(sampleAsleep(sleep, 210, out)).toBe(1);
        expect([...out]).toEqual([1, 0]);
        expect(sleep.quarters[0]).toBe(1);
        expect(sleep.quarters[14]).toBe(0.5);
        expect(sleep.quarters[40]).toBe(0);
    });

    test('has none without a night on these days, or with only a time in bed', () => {
        const night = { start: -60, end: 420, slept: 460 };
        expect(buildSleep(tracks, [])).toBeNull();
        expect(buildSleep(tracks, [{ ...night, date: '2023-01-01' }])).toBeNull();
        expect(buildSleep(tracks, [{ ...night, date: '2024-03-02', slept: 0 }])).toBeNull();
    });
});
