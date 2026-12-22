import { describe, it, expect } from 'vitest';
import { annotatePresenceMinutes, type PositionBasePoint } from './positionsQueries';

// annotatePresenceMinutes only reads the instant (x + y*3_600_000) and writes
// presenceMins, so a point is faked from x alone (y = 0 → x carries the instant
// in ms). Readable gaps come from setting x in whole minutes.
const MIN = 60_000; // ms per minute
function pt(instantMs: number): PositionBasePoint {
    return { x: instantMs, y: 0, presenceMins: 0 } as unknown as PositionBasePoint;
}

/** A watch fix: an episodic source, with its own recorded duration in minutes. */
function garminPt(instantMs: number, mins: number): PositionBasePoint {
    return {
        x: instantMs,
        y: 0,
        presenceMins: 0,
        fSource: 'garmin',
        mins,
    } as unknown as PositionBasePoint;
}

describe('annotatePresenceMinutes', () => {
    it('uses the gap until the next point when it is below 24h', () => {
        const a = pt(0);
        const b = pt(70 * MIN);
        annotatePresenceMinutes([a, b]);
        expect(a.presenceMins).toBe(70);
    });

    it('caps each gap at 24h (1440 min)', () => {
        const a = pt(0);
        const b = pt(5000 * MIN); // ~83h later → clamped to 1440
        annotatePresenceMinutes([a, b]);
        expect(a.presenceMins).toBe(1440);
    });

    it('gives the last point zero presence', () => {
        const a = pt(0);
        const b = pt(70 * MIN);
        annotatePresenceMinutes([a, b]);
        expect(b.presenceMins).toBe(0);
    });

    it('keeps Σ presence ≤ the tracked span (no double-counting, by construction)', () => {
        const instants = [0, 70, 200, 260, 5000, 5100].map((m) => m * MIN);
        const pts = instants.map(pt);
        annotatePresenceMinutes(pts);
        const span = (Math.max(...instants) - Math.min(...instants)) / MIN;
        const total = pts.reduce((s, p) => s + p.presenceMins, 0);
        expect(total).toBeLessThanOrEqual(span);
    });

    it('Σ presence equals the span when every gap is below the cap', () => {
        const instants = [0, 70, 200, 260].map((m) => m * MIN);
        const pts = instants.map(pt);
        annotatePresenceMinutes(pts);
        const total = pts.reduce((s, p) => s + p.presenceMins, 0);
        expect(total).toBe(260); // = last − first, in minutes
    });

    /**
     * A watch records a run and then nothing. The hours after it are the watch
     * being off the wrist, not a stay at the finish line.
     */
    describe('over an episodic source', () => {
        it('never credits a point with more than its own recorded duration', () => {
            const a = garminPt(0, 1); // last fix of a run: one minute of leg
            const b = garminPt(600 * MIN, 1); // the next run, ten hours later
            annotatePresenceMinutes([a, b]);
            expect(a.presenceMins).toBe(1);
        });

        it('still shortens to the gap when the next fix comes sooner', () => {
            const a = garminPt(0, 5);
            const b = garminPt(2 * MIN, 5);
            annotatePresenceMinutes([a, b]);
            expect(a.presenceMins).toBe(2);
        });

        it('leaves a continuous source reaching across the same gap', () => {
            const a = pt(0);
            const b = pt(600 * MIN);
            annotatePresenceMinutes([a, b]);
            expect(a.presenceMins).toBe(600);
        });
    });
});
