<script lang="ts">
    import type { FaceSpot } from '#lib/data/queries/photosQueries.ts';
    import { faceCrop, initials } from '#lib/photos/faces.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';

    /**
     * A person's face, cropped out of the preview of the photo it is in; their
     * initials when the pictures can't be read.
     */
    interface Props {
        /** Null for someone nobody named. */
        name: string | null;
        face: FaceSpot | null;
        size?: number;
    }

    let { name, face, size = 32 }: Props = $props();

    let canvas = $state<HTMLCanvasElement>();
    let drawn = $state(false);

    $effect(() => {
        const spot = face;
        const target = canvas;
        const px = size;
        drawn = false;
        if (!spot || !target || !photoPreviews.available) return;
        let current = true;
        void photoPreviews.url(spot.asset, 'large').then((url) => {
            if (!url || !current) return;
            const image = new Image();
            image.onload = () => {
                if (!current) return;
                const ratio = window.devicePixelRatio || 1;
                target.width = Math.round(px * ratio);
                target.height = Math.round(px * ratio);
                const crop = faceCrop(spot, image.naturalWidth, image.naturalHeight);
                const context = target.getContext('2d');
                if (!context) return;
                context.drawImage(
                    image,
                    crop.x,
                    crop.y,
                    crop.side,
                    crop.side,
                    0,
                    0,
                    target.width,
                    target.height
                );
                drawn = true;
            };
            image.src = url;
        });
        return () => {
            current = false;
        };
    });
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px" title={name ?? 'Not named'}>
    <canvas bind:this={canvas} class:shown={drawn} aria-hidden="true"></canvas>
    {#if !drawn}
        <span class="initials" style:font-size="{Math.round(size * 0.38)}px">
            {name ? initials(name) : '?'}
        </span>
    {/if}
</span>

<style>
    .avatar {
        position: relative;
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 999px;
        overflow: hidden;
        background: var(--module-soft);
        color: var(--module-accent);
    }

    canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        opacity: 0;
    }

    canvas.shown {
        opacity: 1;
    }

    .initials {
        font-weight: 600;
        letter-spacing: 0.02em;
    }
</style>
