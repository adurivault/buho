<script lang="ts">
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photoSelection } from '#lib/stores/photoSelectionStore.svelte.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import {
        getPhotoDetail,
        getScoreCounts,
        getScoreField,
        type FieldPoint,
        type PhotoDetail,
    } from '#lib/data/queries/photosQueries.ts';
    import { SCORE_FAMILIES, familyColor, scoreLabel, storedPhotos } from '#lib/photos/scores.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import LoadingOverlay from '#lib/components/LoadingOverlay.svelte';
    import InfoHint from '#lib/components/InfoHint.svelte';
    import ScoreField from '#lib/components/photos/ScoreField.svelte';
    import ScoreBand from '#lib/components/photos/ScoreBand.svelte';

    /**
     * Apple's taste, laid out: every photo a tile, placed by two of the scores
     * Photos gave it, and under it all the scores of the one picked.
     */

    const module = moduleById('photos');
    const dbReady = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));

    let available = $state.raw(new Set<PhotoScoreId>());
    let x = $state<PhotoScoreId>('pleasant_composition');
    let y = $state<PhotoScoreId>('pleasant_lighting');
    /** Which axis the next score picked goes to. */
    let armed = $state<'x' | 'y'>('x');
    let points = $state.raw<FieldPoint[]>([]);
    let detail = $state.raw<PhotoDetail | null>(null);
    let loading = $state(true);

    let readFor = -1;
    $effect(() => {
        const rows = stored;
        if (!dbReady) {
            readFor = -1;
            return;
        }
        if (readFor === rows) return;
        readFor = rows;
        loading = true;
        void getScoreCounts().then((counts) => {
            const ids = Object.keys(counts) as PhotoScoreId[];
            available = new Set(ids);
            if (!available.has(x)) x = ids[0] ?? x;
            if (!available.has(y) || y === x) y = ids.find((id) => id !== x) ?? y;
            loading = false;
        });
    });

    let fieldSeq = 0;
    $effect(() => {
        const ax = x;
        const ay = y;
        if (!dbReady || loading || !available.has(ax) || !available.has(ay)) return;
        const run = ++fieldSeq;
        void getScoreField(ax, ay).then((rows) => {
            if (run !== fieldSeq) return;
            points = rows;
            // Something to look at from the start: the photo highest on both.
            if (!photoSelection.uuid && rows.length) {
                let best = rows[0];
                for (const row of rows) if (row.x + row.y > best.x + best.y) best = row;
                photoSelection.select(best.uuid);
            }
        });
    });

    let detailSeq = 0;
    $effect(() => {
        const uuid = photoSelection.uuid;
        if (!dbReady || !uuid) {
            detail = null;
            return;
        }
        const run = ++detailSeq;
        void getPhotoDetail(uuid).then((found) => {
            if (run === detailSeq) detail = found;
        });
    });

    function pick(id: PhotoScoreId) {
        if (armed === 'x') {
            if (id === y) y = x;
            x = id;
            armed = 'y';
        } else {
            if (id === x) x = y;
            y = id;
            armed = 'x';
        }
    }

    const chips = $derived.by(() => {
        void themeStore.theme;
        return SCORE_FAMILIES.flatMap((family) =>
            family.scores
                .filter((id) => available.has(id))
                .map((id) => ({
                    id,
                    color: familyColor(family),
                    axis: id === x ? '↔' : id === y ? '↕' : '',
                }))
        );
    });
</script>

<div class="scores-page">
    {#if !dbReady}
        <ModuleEmptyState {module} />
    {:else if loading}
        <div class="loading"><LoadingOverlay message="Reading the scores..." /></div>
    {:else if available.size < 2}
        <p class="empty">
            This library carries too few of Photos’ scores to lay out: Photos computes them on the
            device over time, and had not reached these pictures yet.
        </p>
    {:else}
        <div class="toolbar">
            <div class="axes" role="group" aria-label="Axes">
                <button
                    type="button"
                    class="slot"
                    class:armed={armed === 'x'}
                    onclick={() => (armed = 'x')}
                >
                    ↔ {scoreLabel(x)}
                </button>
                <button
                    type="button"
                    class="slot"
                    class:armed={armed === 'y'}
                    onclick={() => (armed = 'y')}
                >
                    ↕ {scoreLabel(y)}
                </button>
                <InfoHint
                    text="Pick an axis, then a score below. Each photo gets its own tile, as close as it can get to where its two scores put it: photos with the same scores sit side by side."
                />
            </div>
            <div class="chips" role="group" aria-label="Scores">
                {#each chips as chip (chip.id)}
                    <button
                        type="button"
                        class="chip"
                        class:on={chip.axis !== ''}
                        style:--family={chip.color}
                        onclick={() => pick(chip.id)}
                    >
                        <span class="dot"></span>{scoreLabel(chip.id)}{#if chip.axis}<span
                                class="axis"
                            >
                                {chip.axis}
                            </span>{/if}
                    </button>
                {/each}
            </div>
        </div>

        <section class="panel field" aria-label="Every photo, by two scores">
            <ScoreField
                {points}
                xLabel={scoreLabel(x)}
                yLabel={scoreLabel(y)}
                picked={photoSelection.uuid}
                onPick={(uuid) => photoSelection.select(uuid)}
            />
        </section>
        {#if !photoPreviews.available}
            <p class="note">
                Only the database was dropped, so the tiles stay grey: drop the whole Photos library
                to see the pictures.
            </p>
        {/if}

        <ScoreBand {detail} {available} />
    {/if}
</div>

<style>
    .scores-page {
        height: 100%;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1rem;
    }

    .loading {
        position: relative;
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .empty,
    .note {
        font-size: 0.8125rem;
        color: hsl(var(--muted-foreground));
    }

    .toolbar {
        flex: none;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .axes {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .slot {
        height: 2rem;
        padding: 0 0.85rem;
        border-radius: 999px;
        border: 2px solid hsl(var(--border));
        background: hsl(var(--card));
        font-size: 0.8125rem;
        font-weight: 600;
    }

    .slot.armed {
        border-color: hsl(var(--foreground));
    }

    .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
    }

    .chip {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        height: 1.65rem;
        padding: 0 0.6rem;
        border-radius: 999px;
        border: 1px solid hsl(var(--border));
        background: hsl(var(--card));
        font-size: 0.75rem;
        transition:
            background 150ms,
            border-color 150ms;
    }

    .chip:hover {
        border-color: var(--family);
    }

    .chip.on {
        border-color: var(--family);
        background: color-mix(in srgb, var(--family) 18%, hsl(var(--card)));
        font-weight: 600;
    }

    .chip .dot {
        width: 0.45rem;
        height: 0.45rem;
        border-radius: 999px;
        background: var(--family);
    }

    .chip .axis {
        font-size: 0.72rem;
    }

    .panel {
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
        padding: 0.75rem 1rem 0.5rem 0.5rem;
    }

    .field {
        flex: 1;
        min-height: 18rem;
    }

    @media (max-width: 1023px) {
        .scores-page {
            height: auto;
        }

        .field {
            min-height: 26rem;
        }
    }
</style>
