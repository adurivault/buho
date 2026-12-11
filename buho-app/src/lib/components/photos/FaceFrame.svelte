<script lang="ts">
    import type { FlipFace, FrameFace } from '#lib/data/queries/photosQueries.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import FaceAvatar from './FaceAvatar.svelte';

    /**
     * The photo the face shown is in, with every face Photos found in it
     * ringed: a photo holds several faces, each of them someone with faces in
     * other photos. Clicking another face runs the flipbook through that
     * person's faces, from this photo.
     */
    interface Props {
        face: FlipFace | null;
        frame: FrameFace[];
        onHop: (other: FrameFace) => void;
    }

    let { face, frame, onHop }: Props = $props();

    /** The picture shown: kept until the next one is ready, so scrubbing never flashes. */
    let shown = $state<{ asset: string; url: string; width: number; height: number } | null>(null);
    let hovered = $state<string | null>(null);

    $effect(() => {
        const asset = face?.asset;
        if (!asset || !photoPreviews.available) {
            shown = null;
            return;
        }
        if (shown?.asset === asset) return;
        let current = true;
        void photoPreviews.url(asset, 'large').then((url) => {
            if (!url || !current) return;
            const image = new Image();
            image.onload = () => {
                if (current) {
                    shown = { asset, url, width: image.naturalWidth, height: image.naturalHeight };
                }
            };
            image.src = url;
        });
        return () => {
            current = false;
        };
    });

    const others = $derived(frame.filter((f) => f.uuid !== face?.uuid));
    const placed = $derived(
        shown && shown.asset === face?.asset
            ? frame
                  .filter((f) => f.centerX != null && f.centerY != null && (f.size ?? 0) > 0)
                  .map((f) => ({
                      face: f,
                      cx: f.centerX! * shown!.width,
                      cy: (1 - f.centerY!) * shown!.height,
                      r: (f.size! * Math.max(shown!.width, shown!.height)) / 2,
                  }))
            : []
    );
    const spot = (f: FrameFace) =>
        f.centerX != null && f.centerY != null && f.size != null
            ? { asset: f.asset, centerX: f.centerX, centerY: f.centerY, size: f.size }
            : null;
    const nameOf = (f: FrameFace) => f.person ?? (f.personFaces < 2 ? 'Seen once' : 'Not named');
    /** The chips under the photo: everyone else, the most met first. */
    const chips = $derived([...others].sort((a, b) => b.personFaces - a.personFaces).slice(0, 8));
</script>

<div class="frame">
    <div class="picture">
        {#if shown}
            <img src={shown.url} alt="" draggable="false" />
            <svg
                viewBox="0 0 {shown.width} {shown.height}"
                preserveAspectRatio="xMidYMid meet"
                aria-label="The faces in this photo"
                role="group"
            >
                {#each placed as p (p.face.uuid)}
                    {#if p.face.uuid === face?.uuid}
                        <circle cx={p.cx} cy={p.cy} r={p.r * 1.15} class="ring self">
                            <title>{nameOf(p.face)}</title>
                        </circle>
                    {:else}
                        <circle
                            cx={p.cx}
                            cy={p.cy}
                            r={p.r * 1.15}
                            class="ring"
                            class:stranger={p.face.personFaces < 2}
                            class:hovered={hovered === p.face.uuid}
                            role="button"
                            tabindex="0"
                            aria-label="Run through {nameOf(p.face)}’s faces"
                            onpointerenter={() => (hovered = p.face.uuid)}
                            onpointerleave={() => (hovered = null)}
                            onclick={() => onHop(p.face)}
                            onkeydown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    onHop(p.face);
                                }
                            }}
                        >
                            <title>{nameOf(p.face)}</title>
                        </circle>
                    {/if}
                {/each}
            </svg>
        {:else}
            <span class="placeholder">
                {photoPreviews.available ? '' : 'Drop the whole library to see the photos'}
            </span>
        {/if}
    </div>

    <div class="company">
        <span class="caption">
            {#if others.length === 0}
                Alone in the photo
            {:else}
                With {others.length.toLocaleString()}
                {others.length === 1 ? 'other face' : 'other faces'}
            {/if}
        </span>
        <div class="chips">
            {#each chips as other (other.uuid)}
                <button
                    type="button"
                    class="chip"
                    class:hovered={hovered === other.uuid}
                    title="Run through {nameOf(other)}’s faces"
                    onpointerenter={() => (hovered = other.uuid)}
                    onpointerleave={() => (hovered = null)}
                    onclick={() => onHop(other)}
                >
                    <FaceAvatar name={other.person} face={spot(other)} size={24} />
                    <span class:unnamed={!other.person}>{nameOf(other)}</span>
                </button>
            {/each}
            {#if others.length > chips.length}
                <span class="more">+{(others.length - chips.length).toLocaleString()}</span>
            {/if}
        </div>
    </div>
</div>

<style>
    .frame {
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .picture {
        position: relative;
        flex: 1;
        min-height: 0;
        border-radius: var(--radius-md);
        overflow: hidden;
        background: hsl(var(--muted) / 0.4);
    }

    img,
    svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }

    img {
        object-fit: contain;
        user-select: none;
    }

    .ring {
        fill: transparent;
        /* The module's fill is pale in both themes: it reads on any photo. */
        stroke: var(--module-fill);
        stroke-width: 2;
        vector-effect: non-scaling-stroke;
        filter: drop-shadow(0 0 1.5px hsl(0 0% 0% / 0.6));
        cursor: pointer;
        transition: stroke-width 120ms;
    }

    .ring.stranger {
        stroke-dasharray: 4 3;
    }

    .ring.self {
        stroke: var(--module-peak);
        stroke-width: 4;
        stroke-dasharray: none;
        cursor: default;
    }

    .ring.hovered:not(.self),
    .ring:focus-visible {
        stroke-width: 4;
        outline: none;
    }

    .placeholder {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
        font-size: 0.75rem;
        text-align: center;
        color: hsl(var(--muted-foreground));
    }

    .company {
        flex: none;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    .caption {
        font-size: 0.68rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
    }

    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 0.3rem;
        max-height: 3.6rem;
        overflow: hidden;
    }

    .chip {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        height: 1.65rem;
        padding: 0 0.5rem 0 0.15rem;
        border-radius: 999px;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--card));
        font-size: 0.72rem;
        max-width: 10rem;
        cursor: pointer;
    }

    .chip span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .chip .unnamed {
        color: hsl(var(--muted-foreground));
    }

    .chip:hover,
    .chip.hovered {
        border-color: var(--module-peak);
    }

    .more {
        align-self: center;
        font-size: 0.72rem;
        color: hsl(var(--muted-foreground));
    }
</style>
