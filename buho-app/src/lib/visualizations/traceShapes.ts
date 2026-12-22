import { ACTIVITY_KINDS, ACTIVITY_OTHER } from '#lib/data/queries/positionsQueries.ts';
import { weekdayFromMonday } from '#lib/calendar/dates.ts';
import { weekdayName } from '#lib/utils/dates.ts';
import type { RelativeTrack } from './relativeTraces.ts';

/**
 * Every day, or every outing, reduced to its shape — after Dominic Royé's
 * *The shapes of rivers*, which does the same for the world's rivers.
 *
 * A river has two ends to line up on: a source and a mouth. A day mostly
 * comes back to where it started, so its second end is the farthest point it
 * reached instead. Each trace is moved so it starts at the origin and, in the
 * `drop` orientation, turned so that farthest point is due north. Scaled by
 * its own reach on top of that, every trace runs between the same two points
 * and only the route between them is left: an out-and-back is a straight
 * strand, a loop bulges to one side, and which side says which way round it
 * went — so nothing is mirrored.
 *
 * Built on the relative traces (`relativeTraces.ts`): same points, same gaps,
 * re-anchored on each trace's own first point, since the snapped origin a
 * trace was drawn from there can sit a few metres off it.
 *
 * Pure functions (no DB, no DOM).
 */

/**
 * Below this reach a trace has no shape worth drawing: scaled up to the same
 * size as a day out, a day at home is a phone's position noise blown up into
 * a scribble. It is the radius a fix can wander without anyone moving, plus
 * the walk to the corner.
 */
export const MIN_REACH_M = 300;

export interface TraceShape {
    key: string;
    /** Logical day, 'YYYY-MM-DD'. */
    day: string;
    /** Metres east of the trace's own first point. */
    xs: Float32Array;
    /** Metres north of it. */
    ys: Float32Array;
    /** 1 → a tracking gap after this point: never draw across it. */
    gapAfter: Uint8Array;
    /** Distance of the farthest point from the start, in metres. */
    reachM: number;
    farIndex: number;
    /** Ground covered, gaps left out, in metres. */
    lengthM: number;
    /** Bearing of the farthest point, radians clockwise from north. */
    bearing: number;
    /** ACTIVITY_KINDS index covering the most ground; ACTIVITY_OTHER when none does. */
    kind: number;
    startCity: string;
}

export interface ShapeSet {
    shapes: TraceShape[];
    /** Traces left out for never getting {@link MIN_REACH_M} from their start. */
    stayed: number;
}

export function toShapes(tracks: RelativeTrack[], minReachM = MIN_REACH_M): ShapeSet {
    const shapes: TraceShape[] = [];
    let stayed = 0;
    for (const tr of tracks) {
        const n = tr.xs.length;
        if (n < 2) continue;
        const x0 = tr.xs[0];
        const y0 = tr.ys[0];
        const xs = new Float32Array(n);
        const ys = new Float32Array(n);
        let reach = 0;
        let far = 0;
        for (let i = 0; i < n; i++) {
            xs[i] = tr.xs[i] - x0;
            ys[i] = tr.ys[i] - y0;
            const d = Math.hypot(xs[i], ys[i]);
            if (d > reach) {
                reach = d;
                far = i;
            }
        }
        if (reach < minReachM) {
            stayed++;
            continue;
        }

        let length = 0;
        const ground = new Array<number>(ACTIVITY_KINDS.length).fill(0);
        for (let i = 0; i < n - 1; i++) {
            if (tr.gapAfter[i] === 1) continue;
            const d = Math.hypot(xs[i + 1] - xs[i], ys[i + 1] - ys[i]);
            length += d;
            ground[tr.activity[i]] += d;
        }
        let kind = ACTIVITY_OTHER;
        let most = 0;
        for (let k = 0; k < ground.length; k++) {
            if (k !== ACTIVITY_OTHER && ground[k] > most) {
                most = ground[k];
                kind = k;
            }
        }

        shapes.push({
            key: tr.key,
            day: tr.day,
            xs,
            ys,
            gapAfter: tr.gapAfter,
            reachM: reach,
            farIndex: far,
            lengthM: length,
            bearing: Math.atan2(xs[far], ys[far]),
            kind,
            startCity: tr.startCity,
        });
    }
    return { shapes, stayed };
}

/* ------------------------------------------------------------- projection */

/** drop: farthest point due north. compass: as walked, north up. */
export type ShapeOrientation = 'drop' | 'compass';
/** reach: every trace scaled so its farthest point is 1. real: metres. */
export type ShapeScale = 'reach' | 'real';

export interface ProjectedShape {
    /** Plot units, y up: metres, or fractions of the trace's own reach. */
    xs: Float32Array;
    ys: Float32Array;
}

export function project(
    shape: TraceShape,
    orientation: ShapeOrientation,
    scale: ShapeScale
): ProjectedShape {
    const n = shape.xs.length;
    const k = scale === 'reach' ? 1 / shape.reachM : 1;
    // Turning anticlockwise by the bearing brings it back to north.
    const b = orientation === 'drop' ? shape.bearing : 0;
    const c = Math.cos(b) * k;
    const s = Math.sin(b) * k;
    const xs = new Float32Array(n);
    const ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const x = shape.xs[i];
        const y = shape.ys[i];
        xs[i] = x * c - y * s;
        ys[i] = x * s + y * c;
    }
    return { xs, ys };
}

/**
 * The window a set of traces is framed in, in plot units: x from −halfWidth
 * to halfWidth, y from bottom to top. The start is always on the vertical
 * axis, so the axis the shapes are lined up on stays the middle of the panel.
 */
export interface ShapeFrame {
    halfWidth: number;
    bottom: number;
    top: number;
}

/**
 * Share of traces the frame holds whole. Percentiles rather than extremes, so
 * one flight does not shrink every ordinary day to a dot; the few left over
 * run off the edge, which is honest about there being more of them.
 */
const FRAME_P = 0.95;

function percentile(values: number[], p: number): number {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
}

export function frameFor(
    shapes: TraceShape[],
    projected: ProjectedShape[],
    indices: number[],
    orientation: ShapeOrientation,
    scale: ShapeScale
): ShapeFrame {
    const top =
        scale === 'reach'
            ? 1
            : Math.max(
                  1,
                  percentile(
                      indices.map((i) => shapes[i].reachM),
                      FRAME_P
                  )
              );
    if (orientation === 'compass') return { halfWidth: top, bottom: -top, top };

    // Every point is within the reach of the start, so nothing is wider than
    // `top` or further behind the start than it; most are far inside both.
    const wide: number[] = [];
    const behind: number[] = [];
    for (const i of indices) {
        const { xs, ys } = projected[i];
        let w = 0;
        let b = 0;
        for (let j = 0; j < xs.length; j++) {
            if (Math.abs(xs[j]) > w) w = Math.abs(xs[j]);
            if (-ys[j] > b) b = -ys[j];
        }
        wide.push(w);
        behind.push(b);
    }
    return {
        halfWidth: Math.min(top, Math.max(0.3 * top, percentile(wide, FRAME_P))),
        bottom: -Math.min(top, Math.max(0.1 * top, percentile(behind, FRAME_P))),
        top,
    };
}

/* ----------------------------------------------------------------- groups */

export type ShapeGrouping = 'together' | 'weekday' | 'year' | 'kind';

export interface ShapeGroup {
    key: string;
    /** Empty for the single 'together' group. */
    label: string;
    /** Indices into the shape list. */
    indices: number[];
}

export function groupShapes(shapes: TraceShape[], grouping: ShapeGrouping): ShapeGroup[] {
    if (grouping === 'together') {
        return [{ key: 'all', label: '', indices: shapes.map((_, i) => i) }];
    }

    const by = new Map<number, number[]>();
    shapes.forEach((s, i) => {
        const k =
            grouping === 'weekday'
                ? weekdayFromMonday(s.day)
                : grouping === 'year'
                  ? Number(s.day.slice(0, 4))
                  : s.kind;
        const list = by.get(k);
        if (list) list.push(i);
        else by.set(k, [i]);
    });

    let keys = [...by.keys()];
    if (grouping === 'kind') {
        // Busiest first, with the unlabelled catch-all at the end.
        keys.sort((a, b) =>
            a === ACTIVITY_OTHER
                ? 1
                : b === ACTIVITY_OTHER
                  ? -1
                  : by.get(b)!.length - by.get(a)!.length
        );
    } else {
        keys = keys.sort((a, b) => a - b);
    }

    return keys.map((k) => ({
        key: String(k),
        label:
            grouping === 'weekday'
                ? weekdayName(k)
                : grouping === 'year'
                  ? String(k)
                  : ACTIVITY_KINDS[k],
        indices: by.get(k)!,
    }));
}

/** How many real activity kinds the traces cover: below two, a split by kind says nothing. */
export function kindCount(shapes: TraceShape[]): number {
    const seen = new Set<number>();
    for (const s of shapes) if (s.kind !== ACTIVITY_OTHER) seen.add(s.kind);
    return seen.size;
}

/* ------------------------------------------------------------- highlights */

export type HighlightBy = 'farthest' | 'longest' | 'none';

/** The `n` traces of a group that stand out by `by`, most first. */
export function highlights(
    shapes: TraceShape[],
    indices: number[],
    by: HighlightBy,
    n: number
): number[] {
    if (by === 'none' || n <= 0) return [];
    const value = (i: number) => (by === 'farthest' ? shapes[i].reachM : shapes[i].lengthM);
    return [...indices].sort((a, b) => value(b) - value(a)).slice(0, n);
}

/**
 * Where a highlighted trace's label goes: the point that sticks out most from
 * the axis it is lined up on. In the drop every trace shares its two ends, so
 * a label on either would pile onto everyone else's; the widest point is the
 * one that is the trace's own. Compass traces part ways, so it is their
 * farthest point.
 */
export function labelIndex(
    shape: TraceShape,
    p: ProjectedShape,
    orientation: ShapeOrientation
): number {
    if (orientation === 'compass') return shape.farIndex;
    let best = 0;
    for (let i = 1; i < p.xs.length; i++) if (Math.abs(p.xs[i]) > Math.abs(p.xs[best])) best = i;
    return best;
}

/* -------------------------------------------------------------- hit testing */

/**
 * Which trace is under the pointer, over hundreds of thousands of segments.
 *
 * Segments rather than points: a train leg can be one segment a few hundred
 * pixels long, and a point index would only answer at its two ends. Each one
 * is filed in every cell its bounding box touches, clipped to the canvas, so
 * a pointer only ever tests the handful filed around it.
 */
export class HitGrid {
    private ax: number[] = [];
    private ay: number[] = [];
    private bx: number[] = [];
    private by: number[] = [];
    private owner: number[] = [];
    private cells = new Map<number, number[]>();
    private readonly cols: number;
    private readonly rows: number;

    constructor(
        width: number,
        height: number,
        private readonly cell = 16
    ) {
        this.cols = Math.max(1, Math.ceil(width / cell));
        this.rows = Math.max(1, Math.ceil(height / cell));
    }

    add(owner: number, ax: number, ay: number, bx: number, by: number): void {
        const c0 = Math.floor(Math.min(ax, bx) / this.cell);
        const c1 = Math.floor(Math.max(ax, bx) / this.cell);
        const r0 = Math.floor(Math.min(ay, by) / this.cell);
        const r1 = Math.floor(Math.max(ay, by) / this.cell);
        if (c1 < 0 || r1 < 0 || c0 >= this.cols || r0 >= this.rows) return;
        const id = this.owner.length;
        this.ax.push(ax);
        this.ay.push(ay);
        this.bx.push(bx);
        this.by.push(by);
        this.owner.push(owner);
        for (let c = Math.max(0, c0); c <= Math.min(this.cols - 1, c1); c++) {
            for (let r = Math.max(0, r0); r <= Math.min(this.rows - 1, r1); r++) {
                const key = r * this.cols + c;
                const list = this.cells.get(key);
                if (list) list.push(id);
                else this.cells.set(key, [id]);
            }
        }
    }

    /** The owner of the segment nearest (px, py) within `maxDist`, or -1. */
    nearest(px: number, py: number, maxDist: number): number {
        const c = Math.floor(px / this.cell);
        const r = Math.floor(py / this.cell);
        const reach = Math.ceil(maxDist / this.cell);
        let best = -1;
        let bestD = maxDist * maxDist;
        for (let dc = -reach; dc <= reach; dc++) {
            for (let dr = -reach; dr <= reach; dr++) {
                const cc = c + dc;
                const rr = r + dr;
                if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
                const list = this.cells.get(rr * this.cols + cc);
                if (!list) continue;
                for (const id of list) {
                    const d = segDist2(px, py, this.ax[id], this.ay[id], this.bx[id], this.by[id]);
                    if (d <= bestD) {
                        bestD = d;
                        best = this.owner[id];
                    }
                }
            }
        }
        return best;
    }
}

function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const ex = ax + t * dx - px;
    const ey = ay + t * dy - py;
    return ex * ex + ey * ey;
}
