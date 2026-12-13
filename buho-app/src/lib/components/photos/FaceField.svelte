<script lang="ts" module>
    import type { CutFace } from '#lib/photos/faceCuts.ts';

    /** The face under the pointer, for the card beside it. */
    export interface FieldHover {
        /** The face under the pointer, to draw it in the card. */
        face: CutFace;
        /** When its photo was taken. */
        taken: string;
        text: string;
        clientX: number;
        clientY: number;
    }
</script>

<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import type { FaceMeasure } from '#lib/photos/faceMeasures.ts';
    import { layoutField } from '#lib/photos/field.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { chartColors, peakColor } from '#lib/visualizations/themeColors.ts';

    /**
     * Every face as one tile, placed by two measures the way the scores page
     * places photos (see `field.ts`): turned left to right across, leaning one
     * way to the other down, by default. Each face is drawn as it was in its
     * photo, not levelled, so the field shows the heads turning and leaning
     * as it goes. The face the flipbook shows is enlarged where it sits.
     */
    interface Props {
        faces: FlipFace[];
        x: FaceMeasure;
        y: FaceMeasure;
        /** The face the flipbook shows. */
        current: string | null;
        onPick: (uuid: string) => void;
        onHover: (hover: FieldHover | null) => void;
    }

    let { faces, x, y, current, onPick, onHover }: Props = $props();

    /** How much of a tile the face takes across: enough hair and chin to read as a head. */
    const FILL = 0.6;

    let hostWidth = $state(0);
    let hostHeight = $state(0);
    let base = $state<HTMLCanvasElement>();
    let overlay = $state<HTMLCanvasElement>();
    let cutsVersion = $state(0);
    let hovered = $state<number | null>(null);

    /** The faces both measures exist for, with their two values. */
    const points = $derived(
        faces.flatMap((face) => {
            const vx = x.get(face);
            const vy = y.get(face);
            return vx != null && vy != null && Number.isFinite(vx) && Number.isFinite(vy)
                ? [{ face, x: vx, y: vy }]
                : [];
        })
    );
    /** Re-laid out when the faces or the box's shape change, not on every pixel. */
    const aspect = $derived(
        hostWidth > 0 && hostHeight > 0 ? Math.round((hostWidth / hostHeight) * 10) / 10 : 1.6
    );
    const layout = $derived(
        layoutField(
            points.map((p) => p.x),
            points.map((p) => p.y),
            aspect,
            1.08
        )
    );
    const tile = $derived(
        layout.cols && layout.rows
            ? Math.max(2, Math.floor(Math.min(hostWidth / layout.cols, hostHeight / layout.rows)))
            : 0
    );
    const width = $derived(tile * layout.cols);
    const height = $derived(tile * layout.rows);
    const colors = $derived.by(() => {
        void themeStore.theme;
        return { ...chartColors(), peak: peakColor('photos') };
    });

    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    // Every face's small cut, in a scattered order so the field develops
    // evenly rather than row by row.
    $effect(() => {
        const list = points;
        if (!photoPreviews.available) return;
        const order = list
            .map((p, i) => ({ face: p.face, key: Math.sin(i * 12.9898) }))
            .sort((a, b) => a.key - b.key);
        for (const { face } of order) wantCut(face, 'small', 0);
    });

    function setup(target: HTMLCanvasElement) {
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        return context;
    }

    const origin = (i: number) => {
        const at = layout.tileOf[i];
        return { left: (at % layout.cols) * tile, top: Math.floor(at / layout.cols) * tile };
    };

    /** The tiles drawn with their face, so a new cut only draws its own. */
    let drawn = new Set<number>();

    function drawTile(context: CanvasRenderingContext2D, i: number) {
        if (layout.tileOf[i] < 0) return false;
        const { left, top } = origin(i);
        const gap = tile > 6 ? 1 : 0;
        const side = tile - gap;
        const cut = peekCut(points[i].face.uuid, 'small');
        context.save();
        context.beginPath();
        context.rect(left, top, side, side);
        context.clip();
        context.fillStyle = colors.grid;
        context.fillRect(left, top, side, side);
        if (cut) drawCut(context, cut, left, top, side, FILL, false);
        context.restore();
        return !!cut;
    }

    // Everything again when the layout, the size or the theme change.
    $effect(() => {
        const target = base;
        void colors;
        void layout;
        if (!target || !tile) return;
        const context = setup(target);
        drawn = new Set();
        for (let i = 0; i < points.length; i++) if (drawTile(context, i)) drawn.add(i);
    });

    // Then only the tiles whose face has just been cut.
    $effect(() => {
        void cutsVersion;
        const target = base;
        if (!target || !tile) return;
        const context = target.getContext('2d');
        if (!context) return;
        for (let i = 0; i < points.length; i++) {
            if (drawn.has(i)) continue;
            if (peekCut(points[i].face.uuid, 'small') && drawTile(context, i)) drawn.add(i);
        }
    });

    const currentIndex = $derived(current ? points.findIndex((p) => p.face.uuid === current) : -1);

    $effect(() => {
        void cutsVersion;
        const target = overlay;
        const at = currentIndex;
        const over = hovered;
        const c = colors;
        if (!target || !tile) return;
        const context = setup(target);
        if (over != null && over !== at && layout.tileOf[over] >= 0) {
            const { left, top } = origin(over);
            context.strokeStyle = c.ink;
            context.lineWidth = 2;
            context.strokeRect(left - 1, top - 1, tile + 1, tile + 1);
        }
        if (at < 0 || layout.tileOf[at] < 0) return;
        // The face shown, lifted out of the field where it sits.
        const big = Math.min(Math.max(tile * 1.6, 44), width, height);
        const { left, top } = origin(at);
        const bx = Math.min(width - big, Math.max(0, left + tile / 2 - big / 2));
        const by = Math.min(height - big, Math.max(0, top + tile / 2 - big / 2));
        const uuid = points[at].face.uuid;
        const cut = peekCut(uuid, 'large') ?? peekCut(uuid, 'small');
        context.save();
        context.beginPath();
        context.rect(bx, by, big, big);
        context.clip();
        context.fillStyle = c.grid;
        context.fillRect(bx, by, big, big);
        if (cut) drawCut(context, cut, bx, by, big, FILL, false);
        context.restore();
        context.strokeStyle = c.surface;
        context.lineWidth = 4;
        context.strokeRect(bx - 1, by - 1, big + 2, big + 2);
        context.strokeStyle = c.peak;
        context.lineWidth = 2.5;
        context.strokeRect(bx - 1, by - 1, big + 2, big + 2);
    });

    function indexAt(event: MouseEvent): number {
        if (!tile) return -1;
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const col = Math.floor((event.clientX - box.left) / tile);
        const row = Math.floor((event.clientY - box.top) / tile);
        if (col < 0 || row < 0 || col >= layout.cols || row >= layout.rows) return -1;
        return layout.photoAt[row * layout.cols + col];
    }

    function move(event: PointerEvent) {
        const i = indexAt(event);
        hovered = i < 0 ? null : i;
        if (i < 0) {
            onHover(null);
            return;
        }
        const p = points[i];
        onHover({
            face: p.face,
            taken: p.face.taken,
            text: `${x.label}: ${x.format(p.x)} · ${y.label}: ${y.format(p.y)}`,
            clientX: event.clientX,
            clientY: event.clientY,
        });
    }

    /** The two ends of each axis, in words and values. */
    const ends = $derived.by(() => {
        if (!points.length) return null;
        let [xLo, xHi, yLo, yHi] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const p of points) {
            xLo = Math.min(xLo, p.x);
            xHi = Math.max(xHi, p.x);
            yLo = Math.min(yLo, p.y);
            yHi = Math.max(yHi, p.y);
        }
        // An angle says its own side; anything else gets its end's word.
        const end = (m: FaceMeasure, value: number, word: string, first: boolean) =>
            m.signed
                ? m.format(value)
                : first
                  ? `${word} · ${m.format(value)}`
                  : `${m.format(value)} · ${word}`;
        return {
            xLo: end(x, xLo, x.low, true),
            xHi: end(x, xHi, x.high, false),
            yLo: end(y, yLo, y.low, true),
            yHi: end(y, yHi, y.high, false),
        };
    });
</script>

<div class="field">
    <div class="y-axis">
        {#if ends}
            <span>{ends.yHi}</span>
            <span class="name">{y.label}</span>
            <span>{ends.yLo}</span>
        {/if}
    </div>
    <div class="host" bind:clientWidth={hostWidth} bind:clientHeight={hostHeight}>
        <div class="plot" style:width="{width}px" style:height="{height}px">
            <canvas bind:this={base} style:width="{width}px" style:height="{height}px"></canvas>
            <canvas
                bind:this={overlay}
                class="overlay"
                class:pointing={hovered != null}
                style:width="{width}px"
                style:height="{height}px"
                onpointermove={move}
                onpointerleave={() => {
                    hovered = null;
                    onHover(null);
                }}
                onclick={(event) => {
                    const i = indexAt(event);
                    if (i >= 0) onPick(points[i].face.uuid);
                }}
            ></canvas>
        </div>
    </div>
    <div class="x-axis">
        {#if ends}
            <span>{ends.xLo}</span>
            <span class="name">{x.label}</span>
            <span>{ends.xHi}</span>
        {/if}
    </div>
</div>

<style>
    .field {
        display: grid;
        grid-template-columns: 1.1rem minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr) auto;
        gap: 0.35rem;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    /* Read from the top down: the highest value at the top, as in the field. */
    .y-axis {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        align-items: center;
        min-height: 0;
        overflow: hidden;
    }

    .y-axis span {
        writing-mode: vertical-rl;
        transform: rotate(180deg);
        white-space: nowrap;
    }

    .y-axis span,
    .x-axis span {
        font-size: 0.68rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .y-axis .name,
    .x-axis .name {
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--foreground));
    }

    .host {
        min-width: 0;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .plot {
        position: relative;
    }

    canvas {
        position: absolute;
        inset: 0;
        display: block;
    }

    .overlay.pointing {
        cursor: pointer;
    }

    .x-axis {
        grid-column: 2;
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        white-space: nowrap;
    }
</style>
