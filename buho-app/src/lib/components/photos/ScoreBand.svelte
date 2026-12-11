<script lang="ts">
    import type { PhotoDetail } from '#lib/data/queries/photosQueries.ts';
    import { SCORE_FAMILIES, familyColor, scoreLabel, standing } from '#lib/photos/scores.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';
    import PhotoThumb from './PhotoThumb.svelte';

    /**
     * One photo and all of its scores, side by side. The photo sits in a box
     * of fixed size, whatever its shape, so nothing moves from one photo to
     * the next but the dots: each is where the photo stands among the
     * library's on that score, lowest on the left, highest on the right.
     */
    interface Props {
        detail: PhotoDetail | null;
        /** The scores this library carries. */
        available: Set<PhotoScoreId>;
    }

    let { detail, available }: Props = $props();

    const families = $derived.by(() => {
        void themeStore.theme;
        return SCORE_FAMILIES.map((family) => ({
            ...family,
            color: familyColor(family),
            scores: family.scores.filter((id) => available.has(id)),
        })).filter((family) => family.scores.length > 0);
    });

    const taken = $derived.by(() => {
        if (!detail) return '';
        const d = new Date(detail.taken.replace(' ', 'T'));
        return Number.isNaN(d.getTime()) ? detail.taken : d.toLocaleString();
    });

    const position = (id: PhotoScoreId) => {
        const below = detail?.below[id];
        return below == null ? null : below * 100;
    };
</script>

<section class="band" aria-label="The photo picked and its scores">
    <div class="photo">
        <div class="frame">
            {#if detail}
                <PhotoThumb
                    uuid={detail.uuid}
                    size="large"
                    fit="contain"
                    label={detail.filename ?? ''}
                />
            {/if}
        </div>
        {#if detail}
            <p class="meta">
                <strong>{taken}</strong>
                <span>{[detail.cameraModel, detail.origin].filter(Boolean).join(' · ')}</span>
                {#if detail.people.length}<span>{detail.people.join(', ')}</span>{/if}
            </p>
        {:else}
            <p class="meta"><span>Pick a tile to see its scores.</span></p>
        {/if}
    </div>

    <div class="families" style:--columns={families.length}>
        {#each families as family (family.id)}
            <div class="family" style:--family={family.color}>
                <span class="family-name"><span class="swatch"></span>{family.label}</span>
                {#each family.scores as id (id)}
                    {@const at = position(id)}
                    <div
                        class="gauge"
                        title="{scoreLabel(id)}{at == null
                            ? ' · not scored'
                            : ` · ${standing(at / 100)}`}"
                    >
                        <span class="label">{scoreLabel(id)}</span>
                        <span class="track">
                            {#if at != null}<span class="dot" style:left="{at}%"></span>{/if}
                        </span>
                    </div>
                {/each}
            </div>
        {/each}
    </div>
</section>

<style>
    .band {
        display: flex;
        gap: 1.25rem;
        padding: 0.85rem 1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    .photo {
        flex: none;
        width: 13.75rem;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
    }

    /* Fixed, whatever the photo's shape: the gauges never move. */
    .frame {
        width: 13.75rem;
        height: 10.3rem;
        border-radius: 8px;
        overflow: hidden;
        background: hsl(var(--muted) / 0.5);
    }

    .meta {
        display: flex;
        flex-direction: column;
        font-size: 0.75rem;
        line-height: 1.35;
        color: hsl(var(--muted-foreground));
    }

    .meta strong {
        font-weight: 600;
        color: hsl(var(--foreground));
    }

    .families {
        flex: 1;
        min-width: 0;
        display: grid;
        grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
        gap: 1.1rem;
        align-content: start;
    }

    .family {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        min-width: 0;
    }

    .family-name {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        margin-bottom: 0.15rem;
        font-size: 0.78rem;
        font-weight: 600;
    }

    .swatch {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 999px;
        background: var(--family);
    }

    .gauge {
        display: grid;
        grid-template-columns: 5.6rem minmax(0, 1fr);
        align-items: center;
        gap: 0.4rem;
        height: 1.15rem;
    }

    .label {
        font-size: 0.72rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .track {
        position: relative;
        height: 0.5rem;
        border-radius: 999px;
        background: color-mix(in srgb, var(--family) 22%, transparent);
    }

    .dot {
        position: absolute;
        top: 50%;
        width: 0.75rem;
        height: 0.75rem;
        border-radius: 999px;
        background: var(--family);
        box-shadow: 0 0 0 2px hsl(var(--card));
        transform: translate(-50%, -50%);
        transition: left 0.45s cubic-bezier(0.22, 1, 0.36, 1);
    }

    @media (prefers-reduced-motion: reduce) {
        .dot {
            transition: none;
        }
    }

    @media (max-width: 1023px) {
        .band {
            flex-direction: column;
        }

        .families {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }
</style>
