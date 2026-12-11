<script lang="ts">
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';

    /**
     * A picture's preview, read from the dropped library when there is one;
     * a tinted tile with a word in it when there is not — the library's
     * database dropped alone, or a picture Photos has no preview of.
     */
    interface Props {
        uuid: string;
        size?: 'small' | 'large';
        alt?: string;
        /** `cover` fills a tile; `contain` shows the whole picture. */
        fit?: 'cover' | 'contain';
        /** Shown on the tile when the picture can't be. */
        label?: string;
    }

    let { uuid, size = 'small', alt = '', fit = 'cover', label = '' }: Props = $props();

    let url = $state<string | null>(null);
    let failed = $state(false);

    $effect(() => {
        const id = uuid;
        const which = size;
        url = null;
        failed = false;
        if (!photoPreviews.available) return;
        let current = true;
        void photoPreviews.url(id, which).then((found) => {
            if (current) url = found;
        });
        return () => {
            current = false;
        };
    });
</script>

<div class="thumb" class:contain={fit === 'contain'}>
    {#if url && !failed}
        <img src={url} {alt} loading="lazy" decoding="async" onerror={() => (failed = true)} />
    {:else}
        <span class="placeholder">{label}</span>
    {/if}
</div>

<style>
    .thumb {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: var(--module-soft);
        border-radius: inherit;
    }

    img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
    }

    .contain img {
        object-fit: contain;
    }

    .contain {
        background: hsl(var(--muted) / 0.4);
    }

    .placeholder {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0.25rem;
        font-size: 0.625rem;
        line-height: 1.2;
        text-align: center;
        color: var(--module-accent);
        overflow: hidden;
        word-break: break-all;
    }
</style>
