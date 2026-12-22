<script lang="ts">
    import { onMount, untrack } from 'svelte';
    import {
        type DayRaceSegmentRows,
        ACTIVITY_KINDS,
        ACTIVITY_OTHER,
    } from '#lib/data/queries/positionsQueries.ts';
    import type { DayRow } from '#lib/data/geo/daysDataset.ts';
    import {
        buildActivityTraces,
        buildDayTraces,
        hasContinuousRows,
        hasEpisodicRows,
    } from '#lib/visualizations/relativeTraces.ts';
    import {
        HitGrid,
        MIN_REACH_M,
        frameFor,
        groupShapes,
        highlights,
        kindCount,
        labelIndex,
        project,
        toShapes,
        type HighlightBy,
        type ShapeGroup,
        type ShapeGrouping,
        type ShapeOrientation,
        type ShapeScale,
    } from '#lib/visualizations/traceShapes.ts';
    import { chartColors, chartFont, peakColor } from '#lib/visualizations/themeColors.ts';
    import { weekdayFromMonday } from '#lib/calendar/dates.ts';
    import { formatShortDay, weekdayName } from '#lib/utils/dates.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { trackControl } from '#lib/analytics.ts';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';
    import ShareMenu from '#lib/components/ShareMenu.svelte';
    import type { ShareSource } from '#lib/export/index.ts';

    /**
     * Every day, or every outing, drawn as a shape — the positions take on
     * Dominic Royé's *The shapes of rivers*.
     *
     * Its sibling above replays the same traces from one point, as they were
     * walked. This one is still, and it goes a step further: each trace is
     * turned so its farthest point is straight up and, by default, scaled so
     * that point lands on the ring. What is left is only the route between the
     * start and the farthest point, laid over every other one — the strands
     * piling up where most days go, the odd ones bulging out to the sides.
     *
     * Two canvases: the traces, painted once per change of question, and the
     * hovered trace on top, so pointing at a strand never repaints thousands.
     */
    interface Props {
        days: DayRow[];
        segments: DayRaceSegmentRows;
    }

    let { days, segments }: Props = $props();

    const VIZ = 'trace-shapes';

    type TraceSet = 'days' | 'outings';
    const hasDays = $derived(hasContinuousRows(segments));
    const hasOutings = $derived(hasEpisodicRows(segments));
    let chosenSet = $state<TraceSet>('days');
    /** What the reader picked, unless the data has none of it. */
    const traceSet = $derived<TraceSet>(
        (chosenSet === 'days' && hasDays) || !hasOutings ? 'days' : 'outings'
    );

    let orientation = $state<ShapeOrientation>('drop');
    let scale = $state<ShapeScale>('reach');
    let grouping = $state<ShapeGrouping>('together');
    let highlightBy = $state<HighlightBy>('farthest');

    let visible = $state(false);
    let width = $state(0);

    let container = $state<HTMLDivElement | null>(null);
    let stage = $state<HTMLDivElement | null>(null);
    let baseCanvas = $state<HTMLCanvasElement | null>(null);
    let hoverCanvas = $state<HTMLCanvasElement | null>(null);

    /* ------------------------------------------------------------------ data */

    // Nothing is built until the section is on screen: it walks every row.
    const shapeSet = $derived.by(() => {
        if (!visible) return { shapes: [], stayed: 0 };
        const dataset =
            traceSet === 'outings'
                ? buildActivityTraces(segments, days)
                : buildDayTraces(segments, days);
        return toShapes(dataset.tracks);
    });
    const shapes = $derived(shapeSet.shapes);

    const canSplitByKind = $derived(traceSet === 'outings' && kindCount(shapes) >= 2);
    /** A split by kind with one kind in it is one panel under another name. */
    const effectiveGrouping = $derived<ShapeGrouping>(
        grouping === 'kind' && !canSplitByKind ? 'together' : grouping
    );

    const projected = $derived(shapes.map((s) => project(s, orientation, scale)));
    const groups = $derived(groupShapes(shapes, effectiveGrouping));
    /** One frame for every panel, so a split compares like with like. */
    const frame = $derived(
        frameFor(
            shapes,
            projected,
            shapes.map((_, i) => i),
            orientation,
            scale
        )
    );

    /* ---------------------------------------------------------------- layout */

    const GAP = 14;
    const TITLE_H = 24;
    const MIN_PANEL = 170;
    /** Share of the panel the frame fills; the rest is a margin for labels. */
    const FILL = 0.9;

    interface Panel {
        group: ShapeGroup;
        /** The plot box, in CSS pixels. */
        x: number;
        y: number;
        w: number;
        h: number;
        /** Pixels per plot unit, and where the start sits. */
        k: number;
        ox: number;
        oy: number;
        highlighted: number[];
    }

    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

    const layout = $derived.by(() => {
        if (!width || !shapes.length) return { panels: [] as Panel[], height: 0, together: true };
        const together = effectiveGrouping === 'together';
        const cols = together
            ? 1
            : clamp(Math.floor((width + GAP) / (MIN_PANEL + GAP)), 1, groups.length);
        const cellW = (width - GAP * (cols - 1)) / cols;
        const { halfWidth, bottom, top } = frame;
        const aspect = clamp((top - bottom) / (2 * halfWidth), 0.7, 1.3);
        const plotH = together ? clamp(width * aspect, 360, 620) : cellW * aspect;
        const titleH = together ? 0 : TITLE_H;
        const rows = Math.ceil(groups.length / cols);

        const panels = groups.map((group, g): Panel => {
            const col = g % cols;
            const row = Math.floor(g / cols);
            const x = col * (cellW + GAP);
            const y = row * (titleH + plotH + GAP) + titleH;
            const k = Math.min(cellW / (2 * halfWidth), plotH / (top - bottom)) * FILL;
            return {
                group,
                x,
                y,
                w: cellW,
                h: plotH,
                k,
                ox: x + cellW / 2,
                // The frame's middle on the panel's middle.
                oy: y + plotH / 2 + ((top + bottom) / 2) * k,
                highlighted: highlights(shapes, group.indices, highlightBy, together ? 3 : 1),
            };
        });
        return { panels, height: rows * (titleH + plotH) + (rows - 1) * GAP, together };
    });

    /** Which panel each shape is drawn in; the groups partition the shapes. */
    const panelOf = $derived.by(() => {
        const of = new Int32Array(shapes.length);
        layout.panels.forEach((p, pi) => {
            for (const i of p.group.indices) of[i] = pi;
        });
        return of;
    });

    /* ----------------------------------------------------------------- paint */

    let dpr = 1;

    function sized(canvas: HTMLCanvasElement | null, h: number) {
        if (!canvas) return null;
        canvas.width = Math.max(1, Math.round(width * dpr));
        canvas.height = Math.max(1, Math.round(h * dpr));
        const ctx = canvas.getContext('2d');
        ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
        return ctx;
    }

    /**
     * Ink per trace. Hundreds laid over each other at any fixed opacity are a
     * solid block, so it falls with the count and the picture reads as density.
     * Per panel, so a weekday with fifty outings is not left at the opacity
     * meant for a year of them.
     */
    const alphaFor = (n: number) => clamp(2.2 / Math.sqrt(Math.max(1, n)), 0.06, 0.5);

    /** A round distance for the rings: 1, 2 or 5 × a power of ten, in metres. */
    function ringStep(spanM: number): number {
        const raw = spanM / 3;
        const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
        for (const m of [1, 2, 5]) if (raw <= m * pow) return m * pow;
        return 10 * pow;
    }

    function formatDistance(m: number): string {
        if (m < 1000) return `${Math.round(m)} m`;
        const km = m / 1000;
        return `${(km < 10 ? Math.round(km * 10) / 10 : Math.round(km)).toLocaleString()} km`;
    }

    function tracePath(ctx: CanvasRenderingContext2D, p: Panel, i: number) {
        const { xs, ys } = projected[i];
        const gaps = shapes[i].gapAfter;
        ctx.beginPath();
        ctx.moveTo(p.ox + xs[0] * p.k, p.oy - ys[0] * p.k);
        for (let j = 1; j < xs.length; j++) {
            const x = p.ox + xs[j] * p.k;
            const y = p.oy - ys[j] * p.k;
            // A held position is somewhere the trace never walked to.
            if (gaps[j - 1] === 1) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
    }

    function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    type Colors = ReturnType<typeof chartColors>;

    /** Rings in metres, or the one ring every farthest point lands on. */
    function drawGuides(ctx: CanvasRenderingContext2D, p: Panel, c: Colors, labelled: boolean) {
        ctx.save();
        ctx.strokeStyle = c.grid;
        ctx.fillStyle = c.muted;
        ctx.lineWidth = 1;
        ctx.font = chartFont();
        ctx.textBaseline = 'middle';
        if (scale === 'reach') {
            ctx.setLineDash([2, 3]);
            ctx.beginPath();
            ctx.arc(p.ox, p.oy, p.k, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            if (labelled && orientation === 'drop') {
                ctx.textAlign = 'left';
                ctx.fillText('farthest point', p.ox + 8, p.oy - p.k);
                ctx.fillText('start', p.ox + 8, p.oy);
            }
        } else {
            const step = ringStep(frame.top);
            for (let r = step; r <= frame.top * 1.01; r += step) {
                const rp = r * p.k;
                ctx.beginPath();
                ctx.arc(p.ox, p.oy, rp, 0, Math.PI * 2);
                ctx.stroke();
                if (labelled) {
                    ctx.textAlign = 'left';
                    ctx.fillText(
                        formatDistance(r),
                        p.ox + rp * Math.SQRT1_2 + 4,
                        p.oy - rp * Math.SQRT1_2 - 6
                    );
                }
            }
        }
        ctx.restore();
    }

    interface Box {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
    }
    const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

    /**
     * The highlighted traces' dates, nudged off one another and dropped when
     * there is no room left: a label on top of another reads as neither.
     */
    function drawLabels(ctx: CanvasRenderingContext2D, p: Panel, c: Colors, placed: Box[]) {
        ctx.save();
        ctx.font = chartFont('small', 600);
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        for (const i of p.highlighted) {
            const pr = projected[i];
            const j = labelIndex(shapes[i], pr, orientation);
            const ax = p.ox + pr.xs[j] * p.k;
            const ay = p.oy - pr.ys[j] * p.k;
            // Outward from the axis the shapes are lined up on.
            const right = pr.xs[j] >= 0;
            const text = formatShortDay(shapes[i].day);
            const tw = ctx.measureText(text).width;
            for (const dy of [0, -14, 14, -28, 28]) {
                const x0 = right ? ax + 7 : ax - 7 - tw;
                const y = ay + dy;
                const box = { x0: x0 - 2, y0: y - 8, x1: x0 + tw + 2, y1: y + 8 };
                if (box.x0 < p.x || box.x1 > p.x + p.w || box.y0 < p.y || box.y1 > p.y + p.h)
                    continue;
                if (placed.some((b) => overlaps(b, box))) continue;
                placed.push(box);
                ctx.textAlign = 'left';
                ctx.strokeStyle = c.surface;
                ctx.lineWidth = 3;
                ctx.strokeText(text, x0, y);
                ctx.fillStyle = c.ink;
                ctx.fillText(text, x0, y);
                break;
            }
        }
        ctx.restore();
    }

    function paint() {
        hit = null;
        dpr = Math.min(2, window.devicePixelRatio || 1);
        const ctx = sized(baseCanvas, layout.height);
        sized(hoverCanvas, layout.height);
        if (!ctx) return;
        ctx.clearRect(0, 0, width, layout.height);

        const c = chartColors();
        const peak = peakColor('positions');
        const placed: Box[] = [];

        layout.panels.forEach((p, pi) => {
            if (p.group.label) {
                ctx.font = chartFont('small', 600);
                ctx.fillStyle = c.ink;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'alphabetic';
                ctx.fillText(p.group.label, p.x, p.y - 8);
                const lw = ctx.measureText(p.group.label).width;
                ctx.font = chartFont();
                ctx.fillStyle = c.muted;
                ctx.fillText(p.group.indices.length.toLocaleString(), p.x + lw + 6, p.y - 8);
            }

            drawGuides(ctx, p, c, layout.together || pi === 0);

            ctx.save();
            // A strand that runs off its frame must not wander into the next one.
            ctx.beginPath();
            ctx.rect(p.x, p.y, p.w, p.h);
            ctx.clip();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            ctx.strokeStyle = peak;
            ctx.globalAlpha = alphaFor(p.group.indices.length);
            ctx.lineWidth = layout.together ? 1 : 0.8;
            // One stroke per trace: overlaps inside a single path do not build
            // up, and the build-up is the whole picture.
            for (const i of p.group.indices) {
                tracePath(ctx, p, i);
                ctx.stroke();
            }

            ctx.globalAlpha = 1;
            ctx.strokeStyle = c.ink;
            ctx.fillStyle = c.ink;
            ctx.lineWidth = 1.4;
            for (const i of p.highlighted) {
                tracePath(ctx, p, i);
                ctx.stroke();
            }
            if (p.highlighted.length) dot(ctx, p.ox, p.oy, 2.5);
            ctx.restore();

            drawLabels(ctx, p, c, placed);
        });
    }

    $effect(() => {
        void layout;
        void projected;
        void themeStore.theme;
        if (!visible || !baseCanvas) return;
        paint();
        // The hovered trace is the other effect's to follow, not a reason to
        // repaint thousands.
        untrack(paintHover);
    });

    /* ----------------------------------------------------------------- hover */

    let hit: HitGrid | null = null;
    let hovered = $state<{ shape: number; x: number; y: number } | null>(null);
    /** Pixels from a strand within which it counts as pointed at. */
    const HIT_PX = 7;

    /** Built on the first hover after a repaint, not on every repaint. */
    function buildHit(): HitGrid {
        const grid = new HitGrid(width, layout.height);
        for (const p of layout.panels) {
            const inside = (x: number, y: number) =>
                x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
            for (const i of p.group.indices) {
                const { xs, ys } = projected[i];
                const gaps = shapes[i].gapAfter;
                for (let j = 0; j < xs.length - 1; j++) {
                    if (gaps[j] === 1) continue;
                    const ax = p.ox + xs[j] * p.k;
                    const ay = p.oy - ys[j] * p.k;
                    const bx = p.ox + xs[j + 1] * p.k;
                    const by = p.oy - ys[j + 1] * p.k;
                    if (!inside(ax, ay) && !inside(bx, by)) continue;
                    grid.add(i, ax, ay, bx, by);
                }
            }
        }
        return grid;
    }

    function onPointer(e: PointerEvent) {
        if (!stage || !layout.panels.length) return;
        const rect = stage.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        hit ??= buildHit();
        const shape = hit.nearest(x, y, HIT_PX);
        hovered = shape < 0 ? null : { shape, x, y };
    }

    function paintHover() {
        const ctx = hoverCanvas?.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, layout.height);
        const h = hovered;
        if (!h || h.shape >= shapes.length) return;
        const p = layout.panels[panelOf[h.shape]];
        if (!p) return;
        const c = chartColors();
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.x, p.y, p.w, p.h);
        ctx.clip();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = c.surface;
        ctx.lineWidth = 4;
        tracePath(ctx, p, h.shape);
        ctx.stroke();
        ctx.strokeStyle = c.ink;
        ctx.lineWidth = 2;
        tracePath(ctx, p, h.shape);
        ctx.stroke();
        ctx.fillStyle = c.ink;
        const pr = projected[h.shape];
        const far = shapes[h.shape].farIndex;
        dot(ctx, p.ox + pr.xs[0] * p.k, p.oy - pr.ys[0] * p.k, 3);
        dot(ctx, p.ox + pr.xs[far] * p.k, p.oy - pr.ys[far] * p.k, 3);
        ctx.restore();
    }

    $effect(() => {
        void hovered;
        paintHover();
    });

    const tip = $derived.by(() => {
        const h = hovered;
        if (!h || h.shape >= shapes.length) return null;
        const s = shapes[h.shape];
        const kind =
            traceSet === 'outings' && s.kind !== ACTIVITY_OTHER ? ACTIVITY_KINDS[s.kind] : '';
        return {
            x: h.x,
            y: h.y,
            flip: h.x > width - 220,
            title: `${weekdayName(weekdayFromMonday(s.day))} ${formatShortDay(s.day)}`,
            place: [kind, s.startCity !== 'Unknown' ? `from ${s.startCity}` : '']
                .filter(Boolean)
                .join(' · '),
            numbers: `Reached ${formatDistance(s.reachM)} · covered ${formatDistance(s.lengthM)}`,
        };
    });

    /* -------------------------------------------------------------- controls */

    const setOptions = [
        { key: 'days', label: 'Days' },
        { key: 'outings', label: 'Outings' },
    ];
    const orientationOptions = [
        { key: 'drop', label: 'Farthest up' },
        { key: 'compass', label: 'True bearing' },
    ];
    const scaleOptions = [
        { key: 'reach', label: 'Same reach' },
        { key: 'real', label: 'Real distance' },
    ];
    const groupingOptions = $derived([
        { key: 'together', label: 'Together' },
        { key: 'weekday', label: 'Weekday' },
        { key: 'year', label: 'Year' },
        ...(canSplitByKind ? [{ key: 'kind', label: 'Kind' }] : []),
    ]);
    const highlightOptions = [
        { key: 'farthest', label: 'Farthest' },
        { key: 'longest', label: 'Longest' },
        { key: 'none', label: 'None' },
    ];

    function pick<T extends string>(control: string, apply: (v: T) => void) {
        return (key: string) => {
            trackControl(VIZ, control, key);
            hovered = null;
            apply(key as T);
        };
    }

    const onSet = pick<TraceSet>('set', (v) => (chosenSet = v));
    const onOrientation = pick<ShapeOrientation>('orientation', (v) => (orientation = v));
    const onScale = pick<ShapeScale>('scale', (v) => (scale = v));
    const onGrouping = pick<ShapeGrouping>('grouping', (v) => (grouping = v));
    const onHighlight = pick<HighlightBy>('highlight', (v) => (highlightBy = v));

    const unit = $derived(traceSet === 'outings' ? 'outings' : 'days');

    const shareSource = $derived<ShareSource>({
        name: 'trace-shapes',
        title: traceSet === 'outings' ? 'The shape of every outing' : 'The shape of every day',
        caption: 'After The shapes of rivers, by Dominic Royé',
        element: () => stage,
    });

    onMount(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries[0].isIntersecting) return;
                visible = true;
                observer.disconnect();
            },
            { rootMargin: '200px' }
        );
        if (container) observer.observe(container);

        const ro = new ResizeObserver(() => {
            if (container) width = container.clientWidth;
        });
        if (container) ro.observe(container);

        return () => {
            observer.disconnect();
            ro.disconnect();
        };
    });
</script>

<div class="shapes" bind:this={container}>
    <div class="controls">
        {#if hasDays && hasOutings}
            <MeasureToggle label="Show" options={setOptions} value={traceSet} onChange={onSet} />
        {/if}
        <MeasureToggle
            label="Turn"
            options={orientationOptions}
            value={orientation}
            onChange={onOrientation}
        />
        <MeasureToggle label="Size" options={scaleOptions} value={scale} onChange={onScale} />
        <MeasureToggle
            label="Split"
            options={groupingOptions}
            value={effectiveGrouping}
            onChange={onGrouping}
        />
        <MeasureToggle
            label="Highlight"
            options={highlightOptions}
            value={highlightBy}
            onChange={onHighlight}
        />
        <span class="spacer"></span>
        <ShareMenu source={shareSource} vizId={VIZ} floating={false} />
    </div>

    {#if visible && !shapes.length}
        <p class="empty">
            No {traceSet === 'outings' ? 'outing' : 'day'} went more than {MIN_REACH_M} m from where it
            started, so there is no shape to draw.
        </p>
    {:else}
        <div class="plot">
            <div
                bind:this={stage}
                class="stage"
                style:height={`${layout.height || 360}px`}
                role="img"
                aria-label={`The shapes of ${shapes.length.toLocaleString()} ${unit}, each from its start`}
                onpointermove={onPointer}
                onpointerdown={onPointer}
                onpointerleave={() => (hovered = null)}
            >
                <canvas bind:this={baseCanvas} class="layer"></canvas>
                <canvas bind:this={hoverCanvas} class="layer"></canvas>
            </div>
            {#if tip}
                <div
                    class="tip"
                    class:flip={tip.flip}
                    style:left={`${tip.x}px`}
                    style:top={`${tip.y}px`}
                >
                    <strong>{tip.title}</strong>
                    {#if tip.place}<span>{tip.place}</span>{/if}
                    <span class="muted">{tip.numbers}</span>
                </div>
            {/if}
        </div>
        <p class="caption">
            {shapes.length.toLocaleString()}
            {unit}, each from its own start{#if shapeSet.stayed}; {shapeSet.stayed.toLocaleString()}
                that never went {MIN_REACH_M} m from it are left out{/if}. Hover a strand to see
            which one it was. After
            <a
                href="https://dominicroye.github.io/shapes-of-rivers/"
                target="_blank"
                rel="noopener"
            >
                The shapes of rivers
            </a>, by Dominic Royé.
        </p>
    {/if}
</div>

<style>
    .shapes {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .controls {
        display: flex;
        align-items: flex-end;
        gap: 0.75rem 1rem;
        flex-wrap: wrap;
    }

    .spacer {
        flex: 1;
    }

    .plot {
        position: relative;
    }

    .stage {
        position: relative;
        width: 100%;
    }

    .layer {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }

    .tip {
        position: absolute;
        z-index: 2;
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
        max-width: 16rem;
        padding: 0.4rem 0.6rem;
        transform: translate(12px, 12px);
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        background: hsl(var(--card));
        color: hsl(var(--foreground));
        font-size: var(--text-small);
        pointer-events: none;
        white-space: nowrap;
    }

    .tip.flip {
        transform: translate(calc(-100% - 12px), 12px);
    }

    .muted {
        color: hsl(var(--muted-foreground));
    }

    .caption,
    .empty {
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
        margin: 0;
    }

    .caption a {
        color: inherit;
        text-decoration: underline;
    }
</style>
