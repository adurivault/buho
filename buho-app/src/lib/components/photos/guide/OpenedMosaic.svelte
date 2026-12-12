<script lang="ts">
    import { hierarchy, treemap, treemapSquarify } from 'd3';
    import type { OpenedPhoto } from '#lib/data/queries/photosGuideQueries.ts';
    import PhotoThumb from '../PhotoThumb.svelte';
    import PhotoPeek, { peekAt, type PeekAt } from './PhotoPeek.svelte';

    /**
     * The pictures with the highest view counts, each tile as large as its
     * count. A click opens the picture where it is.
     */
    interface Props {
        photos: OpenedPhoto[];
    }

    let { photos }: Props = $props();

    let width = $state(0);
    let frame = $state<HTMLElement | null>(null);
    let peek = $state<PeekAt | null>(null);
    const peeked = $derived(peek ? photos.find((photo) => photo.uuid === peek!.uuid) : null);
    let hovered = $state<string | null>(null);

    const height = $derived(Math.round(Math.max(300, Math.min(520, width * 0.55))));

    const tiles = $derived.by(() => {
        if (width === 0 || photos.length === 0) return [];
        const root = hierarchy<{ children?: OpenedPhoto[] } & Partial<OpenedPhoto>>({
            children: photos,
        })
            .sum((node) => node.views ?? 0)
            .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
        treemap<{ children?: OpenedPhoto[] } & Partial<OpenedPhoto>>()
            .tile(treemapSquarify.ratio(1.2))
            .size([width, height])
            .paddingInner(3)
            .round(true)(root);
        return root.leaves().map((leaf, rank) => {
            const box = leaf as typeof leaf & { x0: number; y0: number; x1: number; y1: number };
            return {
                photo: leaf.data as OpenedPhoto,
                rank,
                x: box.x0,
                y: box.y0,
                w: box.x1 - box.x0,
                h: box.y1 - box.y0,
            };
        });
    });

    const formatDay = (date: string) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
        });
</script>

<div class="mosaic" bind:this={frame} bind:clientWidth={width} style:height="{height}px">
    {#each tiles as tile (tile.photo.uuid)}
        <button
            type="button"
            class="tile"
            class:dim={hovered !== null && hovered !== tile.photo.uuid}
            style:left="{tile.x}px"
            style:top="{tile.y}px"
            style:width="{tile.w}px"
            style:height="{tile.h}px"
            aria-label="Viewed {tile.photo.views.toLocaleString()} times, taken {formatDay(
                tile.photo.date
            )}"
            aria-haspopup="dialog"
            onpointerenter={() => (hovered = tile.photo.uuid)}
            onpointerleave={() => (hovered = null)}
            onclick={(event) => {
                if (frame) peek = peekAt(tile.photo.uuid, event.currentTarget, frame);
            }}
        >
            <PhotoThumb uuid={tile.photo.uuid} label={formatDay(tile.photo.date)} />
            {#if tile.w > 46 && tile.h > 30}
                <span class="count">
                    {tile.photo.views.toLocaleString()}{#if tile.rank === 0}&nbsp;views{/if}
                </span>
            {/if}
            {#if hovered === tile.photo.uuid && tile.w > 90 && tile.h > 54}
                <span class="when">{formatDay(tile.photo.date)}</span>
            {/if}
        </button>
    {/each}
    {#if peek && peeked}
        <PhotoPeek
            at={peek}
            {width}
            title={formatDay(peeked.date)}
            lines={[
                `View count: ${peeked.views.toLocaleString()}`,
                peeked.kind === 'video' ? 'A video' : 'A photo',
            ]}
            onClose={() => (peek = null)}
        />
    {/if}
</div>

<style>
    .mosaic {
        position: relative;
        width: 100%;
    }

    .tile {
        position: absolute;
        padding: 0;
        border: none;
        border-radius: 6px;
        overflow: hidden;
        background: var(--module-soft);
        cursor: pointer;
        transition:
            opacity 0.15s,
            transform 0.15s;
    }

    .tile.dim {
        opacity: 0.55;
    }

    .tile:hover,
    .tile:focus-visible {
        transform: scale(1.015);
        z-index: 1;
        outline: 2px solid var(--module-peak);
        outline-offset: 1px;
    }

    .count,
    .when {
        position: absolute;
        left: 6px;
        padding: 0.05rem 0.4rem;
        border-radius: var(--radius-pill);
        background: hsl(var(--background) / 0.82);
        font-size: var(--text-label);
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        color: hsl(var(--foreground));
        white-space: nowrap;
    }

    .count {
        top: 6px;
    }

    .when {
        bottom: 6px;
        font-weight: 400;
    }
</style>
