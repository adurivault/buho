<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { FlipFace } from '#lib/data/queries/photosQueries.ts';
    import type { FaceAttributeId } from '#lib/types/photos.ts';
    import { drawCut, onCuts, peekCut, wantCut } from '#lib/photos/faceCuts.ts';
    import type { FaceMeasure } from '#lib/photos/faceMeasures.ts';
    import { BLEND, blendWindow } from '#lib/photos/flipbook.ts';
    import { ATTRIBUTE_LABELS, codeLabel, codeText, initials } from '#lib/photos/faces.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { accentSoftColor } from '#lib/visualizations/themeColors.ts';
    import FaceScrub from './FaceScrub.svelte';

    /**
     * One face at a time, enlarged, every face of the group in the same
     * place: dragging along the bars under it runs through them like the
     * pages of a flipbook, in the order picked — a head turning from one
     * profile to the other, leaning, coming closer. Nothing plays by itself.
     * Blended, it shows the faces nearest in that order laid over one
     * another, a ghost that turns as they do.
     */
    interface Props {
        faces: FlipFace[];
        index: number;
        onIndex: (index: number) => void;
        measure: FaceMeasure;
        /** Turn each face so its head stands level. */
        level: boolean;
        /** Lay the nearest faces over one another. */
        blend: boolean;
        /** For the placeholder when the pictures can't be read. */
        name: string | null;
    }

    let { faces, index, onIndex, measure, level, blend, name }: Props = $props();

    /** How much of the square the face itself takes across. */
    const FILL = 0.46;
    /** Faces cut ahead and behind the one shown, so the bars never wait. */
    const AHEAD_LARGE = 14;
    const AHEAD_SMALL = 60;
    /** The guesses shown under the face, as they change from one face to the next. */
    const GUESSES: FaceAttributeId[] = [
        'age',
        'gender',
        'smile',
        'eyes',
        'glasses',
        'facial_hair',
        'face_mask',
        'headgear',
        'expression',
    ];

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

    // The neighbours first, the nearest most: the large cuts for the bars,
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
        const levelled = level;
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
        if (blend) {
            // A running mean: each face laid over the ones before at 1/k.
            let drawn = 0;
            let allSharp = true;
            for (const i of blendWindow(index, faces.length, BLEND)) {
                const large = peekCut(faces[i].uuid, 'large');
                const cut = large ?? peekCut(faces[i].uuid, 'small');
                if (!cut) continue;
                allSharp &&= !!large;
                context.globalAlpha = 1 / (drawn + 1);
                drawCut(context, cut, 0, 0, px, FILL, levelled);
                drawn += 1;
            }
            context.globalAlpha = 1;
            sharp = allSharp;
            return;
        }
        const large = peekCut(current.uuid, 'large');
        const cut = large ?? peekCut(current.uuid, 'small');
        sharp = !!large;
        if (cut) drawCut(context, cut, 0, 0, px, FILL, levelled);
    });

    const when = (taken: string) =>
        new Date(taken.replace(' ', 'T')).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });

    /** Photos' guesses about the face shown, the flags only when they fired. */
    const guesses = $derived.by(() => {
        if (!face) return [];
        return GUESSES.flatMap((attribute): { attribute: FaceAttributeId; text: string }[] => {
            const code = face.attributes[attribute];
            if (code == null) return [];
            if (attribute === 'face_mask') return code ? [{ attribute, text: 'Face covered' }] : [];
            const known = codeLabel(attribute, code);
            return [
                {
                    attribute,
                    text: known ?? `${ATTRIBUTE_LABELS[attribute]} · ${codeText(attribute, code)}`,
                },
            ];
        });
    });
</script>

<div class="flip">
    <div class="stage" bind:clientWidth={stageWidth} bind:clientHeight={stageHeight}>
        <div class="frame" style:width="{side}px" style:height="{side}px">
            <canvas bind:this={canvas} class:soft={!sharp} aria-hidden="true"></canvas>
            {#if !photoPreviews.available}
                <span class="initials">{name ? initials(name) : '?'}</span>
            {/if}
            {#if face}
                <span class="date">
                    {blend ? `${Math.min(BLEND, faces.length)} faces blended` : when(face.taken)}
                </span>
            {/if}
        </div>
    </div>
    <FaceScrub {faces} {index} {measure} {onIndex} />
    <ul class="guesses" aria-label="What Photos guessed from this face">
        <li class="what">Photos guessed</li>
        {#each guesses as guess (guess.attribute)}
            <!-- Keyed on the words: a guess that changes from one face to the
                 next flashes as it does. -->
            {#key guess.text}
                <li class="guess">{guess.text}</li>
            {/key}
        {:else}
            <li class="what">nothing about this face</li>
        {/each}
    </ul>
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

    .guesses {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        gap: 0.25rem;
        margin: 0;
        padding: 0;
        list-style: none;
        min-height: 1.3rem;
        max-height: 2.7rem;
        overflow: hidden;
    }

    .what {
        align-self: center;
        font-size: 0.68rem;
        color: hsl(var(--muted-foreground));
    }

    .guess {
        padding: 0.05rem 0.5rem;
        border-radius: 999px;
        background: var(--module-soft);
        color: var(--module-accent);
        font-size: 0.7rem;
        font-weight: 600;
        animation: changed 600ms ease-out;
    }

    /* Photos changing its mind: the guess lights up as it changes. */
    @keyframes changed {
        from {
            background: var(--module-peak);
            color: hsl(var(--card));
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .guess {
            animation: none;
        }
    }
</style>
