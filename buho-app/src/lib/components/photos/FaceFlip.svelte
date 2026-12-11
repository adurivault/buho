<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { accentSoftColor } from '#lib/visualizations/themeColors.ts';
    import { initials } from '#lib/photos/faces.ts';

    /**
     * One face at a time, enlarged and levelled, every face of the group in
     * the same place: dragging the slider runs through them like the pages
     * of a flipbook. Nothing plays by itself.
     */
    interface Props {
        faces: FlipFace[];
        index: number;
        onIndex: (index: number) => void;
        /** For the placeholder when the pictures can't be read. */
        name: string | null;
    }

    let { faces, index, onIndex, name }: Props = $props();

    /** How much of the square the face itself takes across. */
    const FILL = 0.46;
    /** Faces cut ahead and behind the one shown, so the slider never waits. */
    const AHEAD_LARGE = 14;
    const AHEAD_SMALL = 60;

    let stage = $state<HTMLDivElement>();
    let canvas = $state<HTMLCanvasElement>();
    let stageWidth = $state(0);
    let stageHeight = $state(0);
    let cutsVersion = $state(0);
    const side = $derived(Math.max(0, Math.floor(Math.min(stageWidth, stageHeight))));
    const face = $derived(faces[index] ?? null);
    /** Whether the face shown is the sharp one, or a small cut standing in for it. */
    let sharp = $state(false);

    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    // The neighbours first, the nearest most: the large cuts for the slider,
    // small ones further out to stand in while a large one is made.
    $effect(() => {
        const list = faces;
        const at = index;
        if (!photoPreviews.available || !list.length) return;
        for (let d = 0; d <= AHEAD_SMALL; d++) {
            for (const i of d === 0 ? [at] : [at + d, at - d]) {
                const near = list[i];
                if (!near) continue;
                if (d <= AHEAD_LARGE) wantCut(near, 'large', 1000 - d * 10 + (i > at ? 1 : 0));
                wantCut(near, 'small', 600 - d);
            }
        }
    });

    $effect(() => {
        void cutsVersion;
        void themeStore.theme;
        const target = canvas;
        const current = face;
        const px = side;
        if (!target || px <= 0) return;
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(px * ratio);
        target.height = Math.round(px * ratio);
        const context = target.getContext('2d');
        if (!context) return;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.fillStyle = accentSoftColor('photos');
        context.fillRect(0, 0, px, px);
        if (!current) return;
        const large = peekCut(current.uuid, 'large');
        const cut = large ?? peekCut(current.uuid, 'small');
        sharp = !!large;
        if (cut) drawCut(context, cut, 0, 0, px, FILL);
    });

    function step(event: KeyboardEvent) {
        if (event.key === 'Home') onIndex(0);
        else if (event.key === 'End') onIndex(faces.length - 1);
        else return;
        event.preventDefault();
    }

    const when = (taken: string) =>
        new Date(taken.replace(' ', 'T')).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
</script>

<div class="flip">
    <div
        class="stage"
        bind:this={stage}
        bind:clientWidth={stageWidth}
        bind:clientHeight={stageHeight}
    >
        <div class="frame" style:width="{side}px" style:height="{side}px">
            <canvas bind:this={canvas} class:soft={!sharp} aria-hidden="true"></canvas>
            {#if !photoPreviews.available}
                <span class="initials">{name ? initials(name) : '?'}</span>
            {/if}
            {#if face}
                <span class="date">{when(face.taken)}</span>
            {/if}
        </div>
    </div>
    <label class="scrub">
        <span class="count">
            Face <strong>{(index + 1).toLocaleString()}</strong> of {faces.length.toLocaleString()}
        </span>
        <input
            type="range"
            min="0"
            max={Math.max(0, faces.length - 1)}
            value={index}
            oninput={(event) => onIndex(Number(event.currentTarget.value))}
            onkeydown={step}
            disabled={faces.length < 2}
            aria-label="Which face"
        />
    </label>
</div>

<style>
    .flip {
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .stage {
        flex: 1;
        min-height: 0;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .frame {
        position: relative;
        border-radius: var(--radius-lg);
        overflow: hidden;
        background: var(--module-soft);
        box-shadow: inset 0 0 0 1px hsl(var(--border));
    }

    canvas {
        display: block;
        width: 100%;
        height: 100%;
    }

    /* A small cut standing in while the sharp one is read: softened rather
       than shown pixelated. */
    canvas.soft {
        filter: blur(1.5px);
    }

    .initials {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: var(--font-display);
        font-size: 3rem;
        font-weight: 600;
        color: var(--module-accent);
    }

    .date {
        position: absolute;
        left: 0.6rem;
        bottom: 0.6rem;
        padding: 0.1rem 0.5rem;
        border-radius: 999px;
        background: hsl(var(--card) / 0.88);
        font-family: var(--font-mono);
        font-size: 0.75rem;
        color: hsl(var(--foreground));
    }

    .scrub {
        flex: none;
        display: flex;
        flex-direction: column;
        gap: 0.15rem;
    }

    .count {
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
        font-variant-numeric: tabular-nums;
    }

    .count strong {
        color: hsl(var(--foreground));
    }

    input[type='range'] {
        width: 100%;
        accent-color: var(--module-peak);
    }
</style>
