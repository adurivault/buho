<script lang="ts">
    import { onDestroy } from 'svelte';
    import { drawCut, onCuts, peekCut, wantCut, type CutFace } from '#lib/photos/faceCuts.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { accentSoftColor } from '#lib/visualizations/themeColors.ts';

    /**
     * The face under the pointer, enlarged and levelled, beside the pointer,
     * with what was said about it: a look without moving the flipbook.
     */
    interface Props {
        face: CutFace;
        taken: string;
        text: string;
        clientX: number;
        clientY: number;
    }

    let { face, taken, text, clientX, clientY }: Props = $props();

    const SIDE = 128;
    const WIDTH = SIDE + 12;
    let viewport = $state({ width: 0, height: 0 });
    let canvas = $state<HTMLCanvasElement>();
    let cutsVersion = $state(0);
    const unsubscribe = onCuts(() => (cutsVersion += 1));
    onDestroy(unsubscribe);

    const left = $derived(
        clientX + 16 + WIDTH > viewport.width ? clientX - 16 - WIDTH : clientX + 16
    );
    const top = $derived(Math.max(8, Math.min(viewport.height - SIDE - 70, clientY - SIDE / 2)));

    $effect(() => {
        if (photoPreviews.available) wantCut(face, 'large', 2000);
    });

    $effect(() => {
        void cutsVersion;
        void themeStore.theme;
        const target = canvas;
        if (!target) return;
        const ratio = window.devicePixelRatio || 1;
        target.width = Math.round(SIDE * ratio);
        target.height = Math.round(SIDE * ratio);
        const context = target.getContext('2d');
        if (!context) return;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.fillStyle = accentSoftColor('photos');
        context.fillRect(0, 0, SIDE, SIDE);
        const cut = peekCut(face.uuid, 'large') ?? peekCut(face.uuid, 'small');
        if (cut) drawCut(context, cut, 0, 0, SIDE, 0.5);
    });

    const when = $derived(
        new Date(taken.replace(' ', 'T')).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        })
    );
</script>

<svelte:window bind:innerWidth={viewport.width} bind:innerHeight={viewport.height} />

<div class="card" style:left="{left}px" style:top="{top}px" style:width="{WIDTH}px" role="tooltip">
    <canvas bind:this={canvas} style:width="{SIDE}px" style:height="{SIDE}px" aria-hidden="true"
    ></canvas>
    {#if text}<div class="text">{text}</div>{/if}
    <div class="when">{when}</div>
</div>

<style>
    .card {
        position: fixed;
        z-index: 50;
        padding: 6px;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        background: hsl(var(--popover));
        box-shadow: 0 6px 20px hsl(0 0% 0% / 0.18);
        pointer-events: none;
    }

    canvas {
        display: block;
        border-radius: 6px;
    }

    .text {
        margin-top: 6px;
        font-size: 0.75rem;
        font-weight: 600;
        line-height: 1.3;
    }

    .when {
        margin-top: 2px;
        font-family: var(--font-mono);
        font-size: 0.68rem;
        color: hsl(var(--muted-foreground));
    }
</style>
