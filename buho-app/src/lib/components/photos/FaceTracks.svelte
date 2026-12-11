<script lang="ts" module>
    /** What a track says about the face under the pointer, for the card beside it. */
    export interface TrackHover {
        index: number;
        text: string;
        clientX: number;
        clientY: number;
    }
</script>

<script lang="ts">
    import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
    import type { FaceAttributeId } from '#lib/types/photos.ts';
    import {
        codeSlot,
        indexAt,
        yearTicks,
        type Companion,
        type GuessTrack,
    } from '#lib/photos/flipbook.ts';
    import { ATTRIBUTE_LABELS, codeText } from '#lib/photos/faces.ts';
    import { categoricalColor, otherColor } from '#lib/utils/dimensionColors.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import {
        chartColors,
        chartFont,
        fillColor,
        peakColor,
    } from '#lib/visualizations/themeColors.ts';
    import FaceAvatar from './FaceAvatar.svelte';

    /**
     * The faces side by side, one thin mark each, on as many tracks as there
     * is to say about them: the picture (how big the face, how many others),
     * every guess Photos made, and the people in the same photo. The marks of
     * the face shown are underlined on every track; a click or a drag on the
     * tracks moves the flipbook there.
     */
    interface Props {
        faces: FlipFace[];
        tracks: GuessTrack[];
        companions: Companion[];
        /** Faces in each face's photo, by index. */
        crowd: number[];
        index: number;
        /** The guess the wall is coloured by. */
        colourBy: FaceAttributeId | null;
        /** The most room the tracks may take. */
        maxHeight: number;
        onIndex: (index: number) => void;
        onHover: (hover: TrackHover | null) => void;
        onColourBy: (attribute: FaceAttributeId) => void;
        onHop: (companion: Companion) => void;
    }

    let {
        faces,
        tracks,
        companions,
        crowd,
        index,
        colourBy,
        maxHeight,
        onIndex,
        onHover,
        onColourBy,
        onHop,
    }: Props = $props();

    type Row =
        | { kind: 'section'; label: string }
        | {
              kind: 'measure';
              id: 'size' | 'crowd' | 'yaw';
              label: string;
              hint: string;
              values: (number | null)[];
          }
        | { kind: 'guess'; track: GuessTrack }
        | { kind: 'companion'; companion: Companion; slot: number };

    const SECTION = 22;
    const AXIS = 18;
    const MIN_ROW = 11;
    const MAX_ROW = 15;

    const measures = $derived.by(() => {
        const out: Extract<Row, { kind: 'measure' }>[] = [
            {
                kind: 'measure',
                id: 'size',
                label: 'Face size',
                hint: 'How much of the picture the face took up',
                values: faces.map((f) => f.size),
            },
            {
                kind: 'measure',
                id: 'crowd',
                label: 'Faces in photo',
                hint: 'How many faces Photos found in the same picture',
                values: crowd,
            },
        ];
        if (faces.some((f) => f.yaw != null)) {
            out.push({
                kind: 'measure',
                id: 'yaw',
                label: 'Head turn',
                hint: 'Which way Photos measured the head turned from the camera',
                values: faces.map((f) => f.yaw),
            });
        }
        return out;
    });

    /** Every row, the guesses that don't fit dropped from the end. */
    const layout = $derived.by(() => {
        const fixed = (sections: number) => sections * SECTION + AXIS;
        const companionRows: Row[] = companions.map((companion, slot) => ({
            kind: 'companion',
            companion,
            slot,
        }));
        let shown = tracks.length;
        const build = (guesses: number) => {
            const rows: Row[] = [{ kind: 'section', label: 'In the picture' }, ...measures];
            if (guesses > 0) {
                rows.push({ kind: 'section', label: 'What Photos guessed' });
                for (const track of tracks.slice(0, guesses)) rows.push({ kind: 'guess', track });
            }
            if (companionRows.length) {
                rows.push({ kind: 'section', label: 'In the same photo' });
                rows.push(...companionRows);
            }
            return rows;
        };
        let rows = build(shown);
        const count = () => rows.filter((r) => r.kind !== 'section').length;
        const sections = () => rows.filter((r) => r.kind === 'section').length;
        while (shown > 0 && fixed(sections()) + count() * MIN_ROW > maxHeight) {
            shown -= 1;
            rows = build(shown);
        }
        const room = maxHeight - fixed(sections());
        const row = Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor(room / Math.max(1, count()))));
        let y = 0;
        const placed = rows.map((r) => {
            const height = r.kind === 'section' ? SECTION : row;
            const at = { row: r, y, height };
            y += height;
            return at;
        });
        return { placed, height: y + AXIS, row, hidden: tracks.slice(shown) };
    });

    let plotWidth = $state(0);
    let base = $state<HTMLCanvasElement>();
    let overlay = $state<HTMLCanvasElement>();
    let hovered = $state<number | null>(null);
    let dragging = false;

    const colors = $derived.by(() => {
        void themeStore.theme;
        return {
            ...chartColors(),
            fill: fillColor('photos'),
            peak: peakColor('photos'),
            other: otherColor(),
            font: chartFont('label'),
        };
    });

    const markOf = (i: number, width: number, n: number) => {
        const step = width / n;
        const gap = step > 3 ? 1 : 0;
        return { x: i * step, w: Math.max(0.6, step - gap) };
    };

    function measureScale(row: Extract<Row, { kind: 'measure' }>) {
        const values = row.values.filter((v): v is number => v != null);
        if (row.id === 'yaw') return Math.max(1e-6, ...values.map((v) => Math.abs(v)));
        if (row.id === 'crowd') return Math.log2(Math.max(2, ...values));
        return Math.max(1e-6, ...values);
    }

    function setup(target: HTMLCanvasElement, width: number, height: number) {
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        target.style.width = `${width}px`;
        target.style.height = `${height}px`;
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        return context;
    }

    // The tracks themselves: drawn again only when the faces or the room change.
    $effect(() => {
        const target = base;
        const width = plotWidth;
        const { placed, height } = layout;
        const n = faces.length;
        const c = colors;
        if (!target || width <= 0 || !n) return;
        const context = setup(target, width, height);
        for (const { row, y, height: h } of placed) {
            if (row.kind === 'section') {
                context.fillStyle = c.grid;
                context.fillRect(0, y + h - 4, width, 1);
                continue;
            }
            const top = y + 1;
            const markHeight = h - 3;
            // A faint rail, so a gap reads as "no guess", not as the end.
            context.fillStyle = c.grid;
            context.globalAlpha = 0.45;
            context.fillRect(0, top + markHeight / 2 - 0.5, width, 1);
            context.globalAlpha = 1;
            if (row.kind === 'guess') {
                const { attribute, values } = row.track;
                values.forEach((code, i) => {
                    if (code == null) return;
                    const slot = codeSlot(attribute, code);
                    context.fillStyle = slot == null ? c.other : categoricalColor(slot);
                    const { x, w } = markOf(i, width, n);
                    context.fillRect(x, top, w, markHeight);
                });
            } else if (row.kind === 'companion') {
                context.fillStyle = categoricalColor(row.slot);
                row.companion.present.forEach((here, i) => {
                    if (!here) return;
                    const { x, w } = markOf(i, width, n);
                    context.fillRect(x, top, w, markHeight);
                });
            } else {
                const scale = measureScale(row);
                context.fillStyle = row.id === 'size' ? c.fill : c.peak;
                row.values.forEach((value, i) => {
                    if (value == null) return;
                    const { x, w } = markOf(i, width, n);
                    if (row.id === 'yaw') {
                        const half = markHeight / 2;
                        const bar = Math.max(1, (Math.abs(value) / scale) * half);
                        context.fillRect(x, value > 0 ? top + half - bar : top + half, w, bar);
                        return;
                    }
                    const share =
                        row.id === 'crowd' ? Math.log2(Math.max(1, value)) / scale : value / scale;
                    const bar = Math.max(1, share * markHeight);
                    context.fillRect(x, top + markHeight - bar, w, bar);
                });
            }
        }
        // The years, under the first face of each.
        context.font = c.font;
        context.fillStyle = c.muted;
        context.textBaseline = 'top';
        const axisTop = height - AXIS + 4;
        let lastRight = -Infinity;
        for (const { index: at, year } of yearTicks(faces)) {
            const x = (at / n) * width;
            context.fillStyle = c.grid;
            context.fillRect(x, 0, 1, height - AXIS + 2);
            const label = String(year);
            const labelWidth = context.measureText(label).width;
            if (x < lastRight + 6 || x + labelWidth > width) continue;
            context.fillStyle = c.muted;
            context.fillText(label, x + 2, axisTop);
            lastRight = x + 2 + labelWidth;
        }
    });

    // The face shown, underlined on every track, and the one under the pointer.
    $effect(() => {
        const target = overlay;
        const width = plotWidth;
        const { placed, height } = layout;
        const n = faces.length;
        const c = colors;
        const at = index;
        const over = hovered;
        if (!target || width <= 0 || !n) return;
        const context = setup(target, width, height);
        if (over != null && over !== at) {
            const { x, w } = markOf(over, width, n);
            context.fillStyle = c.ink;
            context.globalAlpha = 0.12;
            context.fillRect(x - 1, 0, w + 2, height - AXIS);
            context.globalAlpha = 1;
        }
        const step = width / n;
        const w = Math.max(3, step);
        const x = Math.min(width - w, Math.max(0, at * step + step / 2 - w / 2));
        context.fillStyle = c.ink;
        context.globalAlpha = 0.3;
        context.fillRect(x + w / 2 - 0.5, 0, 1, height - AXIS);
        context.globalAlpha = 1;
        for (const { row, y, height: h } of placed) {
            if (row.kind === 'section') continue;
            context.fillRect(x - 1, y + h - 2, w + 2, 2);
        }
    });

    function rowAt(y: number) {
        return layout.placed.find((p) => y >= p.y && y < p.y + p.height)?.row ?? null;
    }

    function describe(row: Row | null, i: number): string {
        const face = faces[i];
        if (!row || !face) return '';
        if (row.kind === 'guess') {
            const code = row.track.values[i];
            const label = ATTRIBUTE_LABELS[row.track.attribute];
            return code == null
                ? `${label}: Photos made no guess`
                : `${label}, as Photos guessed: ${codeText(row.track.attribute, code)}`;
        }
        if (row.kind === 'companion') {
            const who = row.companion.name ?? 'Someone not named';
            return row.companion.present[i] ? `With ${who}` : `${who} is not in it`;
        }
        if (row.kind === 'measure') {
            const value = row.values[i];
            if (value == null) return `${row.label}: not measured`;
            if (row.id === 'size') {
                return `Face ${Math.round(value * 100).toLocaleString()}% of the picture across`;
            }
            if (row.id === 'crowd') {
                return value === 1
                    ? 'The only face in the photo'
                    : `${value.toLocaleString()} faces in the photo`;
            }
            const degrees = Math.round((value * 180) / Math.PI);
            return `Head turned ${Math.abs(degrees).toLocaleString()}° ${degrees >= 0 ? 'one way' : 'the other way'}`;
        }
        return '';
    }

    function point(event: PointerEvent) {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        return { i: indexAt(x, box.width, faces.length), y };
    }

    function move(event: PointerEvent) {
        const { i, y } = point(event);
        hovered = i;
        if (dragging && i !== index) onIndex(i);
        onHover({
            index: i,
            text: describe(rowAt(y), i),
            clientX: event.clientX,
            clientY: event.clientY,
        });
    }

    function down(event: PointerEvent) {
        dragging = true;
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        onIndex(point(event).i);
    }

    function leave() {
        hovered = null;
        onHover(null);
    }
</script>

<div class="tracks" style:height="{layout.height}px">
    <div class="labels">
        {#each layout.placed as { row, height }, i (i)}
            {#if row.kind === 'section'}
                <span class="section" style:height="{height}px">{row.label}</span>
            {:else if row.kind === 'measure'}
                <span class="label" style:height="{height}px" title={row.hint}>{row.label}</span>
            {:else if row.kind === 'guess'}
                <button
                    type="button"
                    class="label pick"
                    class:on={colourBy === row.track.attribute}
                    style:height="{height}px"
                    title="Colour the wall by this guess"
                    onclick={() => onColourBy(row.track.attribute)}
                >
                    {ATTRIBUTE_LABELS[row.track.attribute]}
                </button>
            {:else}
                <button
                    type="button"
                    class="label person"
                    style:height="{height}px"
                    style:--slot={categoricalColor(row.slot)}
                    title="Run through {row.companion.name ??
                        'their'} faces, from the photo nearest this one"
                    onclick={() => onHop(row.companion)}
                >
                    <FaceAvatar
                        name={row.companion.name}
                        face={row.companion.face.centerX != null &&
                        row.companion.face.centerY != null &&
                        row.companion.face.size != null
                            ? {
                                  asset: row.companion.face.asset,
                                  centerX: row.companion.face.centerX,
                                  centerY: row.companion.face.centerY,
                                  size: row.companion.face.size,
                              }
                            : null}
                        size={Math.max(12, height - 3)}
                    />
                    <span class="who" class:unnamed={!row.companion.name}>
                        {row.companion.name ?? 'Not named'}
                    </span>
                    <span class="n">{row.companion.together.toLocaleString()}</span>
                </button>
            {/if}
        {/each}
        {#if layout.hidden.length}
            <span
                class="hidden"
                title={layout.hidden.map((t) => ATTRIBUTE_LABELS[t.attribute]).join(', ')}
            >
                +{layout.hidden.length} more
            </span>
        {/if}
    </div>
    <div class="plot" bind:clientWidth={plotWidth}>
        <canvas bind:this={base} aria-hidden="true"></canvas>
        <canvas
            bind:this={overlay}
            class="overlay"
            onpointermove={move}
            onpointerdown={down}
            onpointerup={() => (dragging = false)}
            onpointercancel={() => (dragging = false)}
            onpointerleave={leave}
        ></canvas>
    </div>
</div>

<style>
    .tracks {
        display: grid;
        grid-template-columns: 8.5rem minmax(0, 1fr);
        column-gap: 0.75rem;
    }

    .labels {
        position: relative;
        display: flex;
        flex-direction: column;
        min-width: 0;
    }

    .section {
        display: flex;
        align-items: flex-end;
        padding-bottom: 6px;
        box-sizing: border-box;
        font-size: 0.68rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
        white-space: nowrap;
    }

    .label {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        min-width: 0;
        padding: 0;
        border: 0;
        background: none;
        font-size: 0.72rem;
        line-height: 1;
        color: hsl(var(--foreground));
        text-align: left;
        white-space: nowrap;
        overflow: hidden;
    }

    .pick {
        cursor: pointer;
    }

    .pick:hover {
        color: var(--module-accent);
    }

    .pick.on {
        font-weight: 700;
        color: var(--module-accent);
    }

    .pick.on::before {
        content: '';
        flex: none;
        width: 0.4rem;
        height: 0.4rem;
        border-radius: 999px;
        background: var(--module-peak);
    }

    .person {
        cursor: pointer;
    }

    .person :global(.avatar) {
        box-shadow: 0 0 0 1.5px var(--slot);
    }

    .who {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .who.unnamed {
        color: hsl(var(--muted-foreground));
    }

    .person:hover .who {
        color: var(--module-accent);
    }

    .n {
        margin-left: auto;
        font-size: 0.66rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .hidden {
        position: absolute;
        bottom: 0;
        font-size: 0.66rem;
        color: hsl(var(--muted-foreground));
    }

    .plot {
        position: relative;
        min-width: 0;
    }

    canvas {
        position: absolute;
        inset: 0 auto auto 0;
        display: block;
    }

    .overlay {
        cursor: ew-resize;
        touch-action: none;
    }
</style>
