<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { PersonTraits } from '#lib/data/queries/photosQueries.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import { TRAITS, rowEnds, swarm, traitRow } from '#lib/photos/faceMeasures.ts';
    import { initials } from '#lib/photos/faces.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import {
        accentSoftColor,
        chartColors,
        chartFont,
        peakColor,
    } from '#lib/visualizations/themeColors.ts';

    /**
     * The people side by side, trait by trait: on each row a face per person,
     * placed by how often Photos guessed them smiling, how far it measured
     * their head turned, and so on — the least on the left, the most on the
     * right. Hovering someone lights them up on every row; a click runs the
     * flipbook through their faces.
     */
    interface Props {
        people: PersonTraits[];
        selected: string | null;
        /** The most room the rows may take. */
        maxHeight: number;
        onPick: (personKey: string) => void;
    }

    let { people, selected, maxHeight, onPick }: Props = $props();

    const MIN_ROW = 30;
    const MAX_ROW = 42;

    let width = $state(0);
    let canvas = $state<HTMLCanvasElement>();
    let cutsVersion = $state(0);
    let hovered = $state<{ personKey: string; row: number; x: number; y: number } | null>(null);

    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    $effect(() => {
        if (!photoPreviews.available) return;
        for (const person of people) {
            if (person.face) wantCut(person.face, 'small', 50, 'people');
        }
    });

    /** The traits enough people carry, as many as fit. */
    const rows = $derived.by(() => {
        const all = TRAITS.map((trait) => ({ trait, placed: traitRow(people, trait.id) })).filter(
            (row) => row.placed.length >= 2
        );
        const fit = Math.max(1, Math.floor(maxHeight / MIN_ROW));
        return all.slice(0, fit);
    });
    const rowHeight = $derived(
        Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor(maxHeight / Math.max(1, rows.length))))
    );
    const radius = $derived(Math.max(8, Math.min(13, rowHeight / 2 - 3)));
    const height = $derived(rows.length * rowHeight);

    /** Where each person sits on each row. */
    const discs = $derived.by(() =>
        rows.map(({ trait, placed }) => {
            const values = placed.map((p) => p.value);
            const lo = Math.min(...values);
            const hi = Math.max(...values);
            const span = width - radius * 2;
            const xs = values.map((v) => {
                const share = hi > lo ? (v - lo) / (hi - lo) : 0.5;
                return radius + (trait.reversed ? 1 - share : share) * span;
            });
            const ys = swarm(xs, radius, rowHeight);
            return {
                trait,
                lo,
                hi,
                discs: placed.map((p, i) => ({ ...p, x: xs[i], y: ys[i] })),
            };
        })
    );

    const colors = $derived.by(() => {
        void themeStore.theme;
        return {
            ...chartColors(),
            soft: accentSoftColor('photos'),
            peak: peakColor('photos'),
            font: chartFont('small', 600),
        };
    });

    function disc(
        context: CanvasRenderingContext2D,
        person: PersonTraits,
        cx: number,
        cy: number,
        r: number
    ) {
        const cut = person.face ? peekCut(person.face.uuid, 'small') : undefined;
        context.save();
        context.beginPath();
        context.arc(cx, cy, r, 0, Math.PI * 2);
        context.fillStyle = colors.soft;
        context.fill();
        context.clip();
        if (cut) {
            drawCut(context, cut, cx - r, cy - r, r * 2, 0.62);
        } else {
            context.fillStyle = colors.peak;
            context.font = colors.font;
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(person.name ? initials(person.name) : '?', cx, cy);
        }
        context.restore();
    }

    $effect(() => {
        void cutsVersion;
        const target = canvas;
        const c = colors;
        const over = hovered?.personKey ?? null;
        const chosen = selected;
        if (!target || width <= 0 || !height) return;
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(width * ratio);
        target.height = Math.round(height * ratio);
        const context = target.getContext('2d')!;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, width, height);
        discs.forEach((row, r) => {
            const top = r * rowHeight;
            context.fillStyle = c.grid;
            context.fillRect(radius, top + rowHeight / 2 - 0.5, width - radius * 2, 1);
            if (r > 0) context.fillRect(0, top, width, 1);
            const lifted = (key: string) => key === over || key === chosen;
            context.globalAlpha = over ? 0.35 : 1;
            for (const d of row.discs) {
                if (!lifted(d.person.personKey)) disc(context, d.person, d.x, top + d.y, radius);
            }
            context.globalAlpha = 1;
            for (const d of row.discs) {
                const key = d.person.personKey;
                if (!lifted(key)) continue;
                const r2 = radius * 1.3;
                const cy = Math.min(top + rowHeight - r2, Math.max(top + r2, top + d.y));
                disc(context, d.person, d.x, cy, r2);
                context.beginPath();
                context.arc(d.x, cy, r2 + 1, 0, Math.PI * 2);
                context.strokeStyle = key === over ? c.ink : c.peak;
                context.lineWidth = 2;
                context.stroke();
            }
        });
    });

    function find(event: PointerEvent | MouseEvent) {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const px = event.clientX - box.left;
        const py = event.clientY - box.top;
        const r = Math.floor(py / rowHeight);
        const row = discs[r];
        if (!row) return null;
        let best: { personKey: string; distance: number } | null = null;
        for (const d of row.discs) {
            const distance = Math.hypot(d.x - px, r * rowHeight + d.y - py);
            if (distance <= radius * 1.3 && (!best || distance < best.distance)) {
                best = { personKey: d.person.personKey, distance };
            }
        }
        return best ? { personKey: best.personKey, row: r, x: px, y: py } : null;
    }

    const tip = $derived.by(() => {
        if (!hovered) return null;
        const row = discs[hovered.row];
        const d = row?.discs.find((item) => item.person.personKey === hovered!.personKey);
        if (!row || !d) return null;
        const found = d.person.traits[row.trait.id];
        return {
            name: d.person.name ?? 'Not named',
            text: found ? row.trait.describe(found.value, found.faces) : '',
        };
    });
</script>

<div class="traits" style:height="{height}px">
    <ul class="labels">
        {#each discs as row (row.trait.id)}
            <li style:height="{rowHeight}px">
                <span class="label">{row.trait.label}</span>
                <span class="source">
                    {row.trait.source === 'guessed' ? 'Photos’ guess' : 'measured'}
                </span>
            </li>
        {/each}
    </ul>
    <div class="plot" bind:clientWidth={width}>
        <canvas
            bind:this={canvas}
            style:width="{width}px"
            style:height="{height}px"
            class:pointing={hovered != null}
            onpointermove={(event) => (hovered = find(event))}
            onpointerleave={() => (hovered = null)}
            onclick={(event) => {
                const found = find(event);
                if (found) onPick(found.personKey);
            }}
        ></canvas>
        {#each discs as row, r (row.trait.id)}
            {@const [left, right] = rowEnds(row.trait, row.discs)}
            <span class="end left" style:top="{(r + 1) * rowHeight - 13}px">{left}</span>
            <span class="end right" style:top="{(r + 1) * rowHeight - 13}px">{right}</span>
        {/each}
        {#if hovered && tip}
            <div
                class="tip"
                class:flip={hovered.x > width / 2}
                style:left="{hovered.x}px"
                style:top="{hovered.y}px"
                role="tooltip"
            >
                <strong>{tip.name}</strong>
                <span>{tip.text}</span>
            </div>
        {/if}
    </div>
</div>

<style>
    .traits {
        display: grid;
        grid-template-columns: 7.5rem minmax(0, 1fr);
        column-gap: 0.75rem;
    }

    .labels {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .labels li {
        display: flex;
        flex-direction: column;
        justify-content: center;
        line-height: 1.15;
    }

    .label {
        font-size: 0.75rem;
        font-weight: 600;
        color: hsl(var(--foreground));
    }

    .source {
        font-size: 0.62rem;
        color: hsl(var(--muted-foreground));
    }

    .plot {
        position: relative;
        min-width: 0;
    }

    canvas {
        position: absolute;
        inset: 0;
        display: block;
    }

    canvas.pointing {
        cursor: pointer;
    }

    .end {
        position: absolute;
        padding: 0 0.25rem;
        border-radius: 4px;
        background: hsl(var(--card) / 0.85);
        font-size: 0.6rem;
        color: hsl(var(--muted-foreground));
        pointer-events: none;
    }

    .end.left {
        left: 0;
    }

    .end.right {
        right: 0;
    }

    .tip {
        position: absolute;
        z-index: 5;
        width: max-content;
        max-width: 16rem;
        transform: translate(14px, -50%);
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
        padding: 0.35rem 0.55rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        background: hsl(var(--popover));
        box-shadow: 0 6px 20px hsl(0 0% 0% / 0.18);
        font-size: 0.72rem;
        line-height: 1.3;
        pointer-events: none;
    }

    .tip.flip {
        transform: translate(calc(-100% - 14px), -50%);
    }
</style>
