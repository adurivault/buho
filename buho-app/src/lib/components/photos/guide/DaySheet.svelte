<script lang="ts">
    import type { DayPhoto } from '#lib/data/queries/photosGuideQueries.ts';
    import { shotWord } from '#lib/visualizations/photosGuide.ts';
    import PhotoThumb from '../PhotoThumb.svelte';

    /**
     * A day's pictures side by side, in the order they were taken: a contact
     * sheet under the day's line. The tiles shrink as the day fills, so a busy
     * day still fits in a few rows; past `max`, the rest are counted in a last
     * tile rather than drawn.
     */
    interface Props {
        photos: DayPhoto[];
        /** The picked photo's place in the day. */
        selected: number | null;
        /** The photo under the pointer on the day's line. */
        hovered?: number | null;
        onSelect: (index: number) => void;
        max?: number;
    }

    let { photos, selected, hovered = null, onSelect, max = 96 }: Props = $props();

    const size = $derived(photos.length <= 16 ? 104 : photos.length <= 40 ? 80 : 60);
    const shown = $derived(photos.slice(0, max));
    const rest = $derived(Math.max(0, photos.length - shown.length));
</script>

<ul class="sheet" style:--tile="{size}px" aria-label="The day's pictures, in the order taken">
    {#each shown as photo, index (photo.uuid)}
        <li>
            <button
                type="button"
                class:picked={index === selected}
                class:hovered={index === hovered}
                class:faint={photo.subtype === 'screenshot' || photo.subtype === 'screen-recording'}
                aria-pressed={index === selected}
                aria-label="{photo.time.slice(0, 5)}, {shotWord(photo).toLowerCase()}"
                onclick={() => onSelect(index)}
            >
                <PhotoThumb uuid={photo.uuid} label={photo.time.slice(0, 5)} />
                {#if photo.kind === 'video'}<span class="badge">▶</span>{/if}
            </button>
        </li>
    {/each}
    {#if rest > 0}
        <li class="more">+{rest.toLocaleString()}</li>
    {/if}
</ul>

<style>
    .sheet {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(var(--tile), 1fr));
        gap: 4px;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        aspect-ratio: 1;
        min-width: 0;
    }

    button {
        position: relative;
        display: block;
        width: 100%;
        height: 100%;
        padding: 0;
        border: none;
        border-radius: 6px;
        background: none;
        cursor: pointer;
        outline: 2px solid transparent;
        outline-offset: 1px;
        transition:
            outline-color 0.12s,
            transform 0.12s;
    }

    button :global(.thumb) {
        border-radius: 6px;
    }

    button.faint {
        opacity: 0.6;
    }

    button:hover,
    button.hovered {
        outline-color: var(--module-fill);
        opacity: 1;
    }

    button.picked {
        outline-color: var(--module-peak);
        transform: scale(1.04);
        z-index: 1;
        opacity: 1;
    }

    button:focus-visible {
        outline-color: var(--module-accent);
    }

    .badge {
        position: absolute;
        right: 4px;
        bottom: 4px;
        padding: 0 4px;
        border-radius: 4px;
        background: hsl(var(--background) / 0.8);
        font-size: 9px;
        line-height: 14px;
        color: hsl(var(--foreground));
    }

    .more {
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 6px;
        background: var(--module-soft);
        font-size: var(--text-small);
        font-weight: 600;
        color: var(--module-accent);
    }
</style>
