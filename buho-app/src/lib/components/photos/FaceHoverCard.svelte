<script lang="ts">
    import PhotoThumb from './PhotoThumb.svelte';

    /**
     * The photo a face under the pointer is in, beside the pointer, with what
     * was said about that face: a look without moving the flipbook.
     */
    interface Props {
        asset: string;
        taken: string;
        text: string;
        clientX: number;
        clientY: number;
    }

    let { asset, taken, text, clientX, clientY }: Props = $props();

    const WIDTH = 220;
    let viewport = $state({ width: 0, height: 0 });
    const left = $derived(
        clientX + 16 + WIDTH > viewport.width ? clientX - 16 - WIDTH : clientX + 16
    );
    const top = $derived(Math.max(8, Math.min(viewport.height - 230, clientY - 110)));

    const when = $derived(
        new Date(taken.replace(' ', 'T')).toLocaleString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })
    );
</script>

<svelte:window bind:innerWidth={viewport.width} bind:innerHeight={viewport.height} />

<div class="card" style:left="{left}px" style:top="{top}px" style:width="{WIDTH}px" role="tooltip">
    <div class="photo"><PhotoThumb uuid={asset} size="large" fit="contain" /></div>
    <div class="when">{when}</div>
    {#if text}<div class="text">{text}</div>{/if}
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

    .photo {
        aspect-ratio: 4 / 3;
        border-radius: 4px;
        overflow: hidden;
    }

    .when {
        margin-top: 6px;
        font-family: var(--font-mono);
        font-size: 0.7rem;
        color: hsl(var(--muted-foreground));
    }

    .text {
        margin-top: 2px;
        font-size: 0.75rem;
        font-weight: 600;
        line-height: 1.3;
    }
</style>
