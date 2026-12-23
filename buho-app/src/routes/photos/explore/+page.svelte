<script lang="ts">
    import PhotoThumb from '#lib/components/photos/PhotoThumb.svelte';
    import ScoreHistograms, {
        type HistogramRow,
    } from '#lib/components/photos/ScoreHistograms.svelte';
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import { getPhotoBasePoints, type PhotoBasePoint } from '#lib/data/queries/photosQueries.ts';
    import { dowLabel, inWindow, soleFailure } from '#lib/explorer/crossfilter.ts';
    import { Explorer, YEAR } from '#lib/explorer/explorer.svelte.ts';
    import {
        binIndex,
        binsToRange,
        equalEdges,
        inRange,
        position,
        rangeToBins,
        scoreDomain,
    } from '#lib/photos/histograms.ts';
    import { SCORE_FAMILIES, familyColor, scoreLabel } from '#lib/photos/scores.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { PHOTO_SCORES } from '#lib/types/photos.ts';
    import { formatAt } from '#lib/utils/dates.ts';

    /** Bins per histogram: enough to see a shape, few enough to pick by hand. */
    const BINS = 20;
    /** Photos in the strip under the histograms. */
    const PREVIEWS = 8;

    const explorer: Explorer<PhotoBasePoint> = new Explorer<PhotoBasePoint>({
        module: 'photos',
        load: getPhotoBasePoints,
        breakdowns: [
            { key: 'kind', field: 'fKind', label: 'Kind' },
            {
                key: 'opened',
                label: 'Opened',
                of: (photo) => photo.views,
                widening: true,
                tails: 0.002,
                unit: 'times',
                missing: 'not counted',
            },
            { key: 'origin', field: 'fOrigin', label: 'Added by' },
            { key: 'camera', field: 'fCamera', label: 'Camera' },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            YEAR,
        ],
        tests: () =>
            scores.flatMap(({ key, read }) => {
                const range = explorer.range(key);
                if (!range) return [];
                return [
                    { key, value: range, pass: (p: PhotoBasePoint) => inRange(read(p), range) },
                ];
            }),
        measures: [
            {
                key: 'photos',
                label: 'Photos',
                of: () => 1,
                format: (value) => `${value.toLocaleString()} photos`,
            },
        ],
    });

    // --- Histograms -----------------------------------------------------------

    /** Every score this library carries, family by family. */
    const scores = $derived.by(() =>
        SCORE_FAMILIES.flatMap((family) =>
            family.scores.flatMap((id) => {
                const index = PHOTO_SCORES.findIndex((score) => score.id === id);
                const read = (photo: PhotoBasePoint) => photo.scores[index];
                const domain = scoreDomain(explorer.points.map(read));
                if (!domain) return [];
                return [{ id, key: `range:${id}`, family, read, edges: equalEdges(domain, BINS) }];
            })
        )
    );
    const emptyBins = () => scores.map(() => new Array<number>(BINS).fill(0));

    /** The whole library, per score and bin. */
    const libraryBins = $derived.by(() => {
        const bins = emptyBins();
        for (const photo of explorer.points) {
            scores.forEach(({ read, edges }, i) => {
                const value = read(photo);
                if (!Number.isNaN(value)) bins[i][binIndex(value, edges)] += 1;
            });
        }
        return bins;
    });

    /** The selection. Like the pies, each histogram ignores its own range. */
    const selectionBins = $derived.by(() => {
        const bins = emptyBins();
        for (const photo of explorer.points) {
            if (!inWindow(photo, explorer.window)) continue;
            const failed = soleFailure(photo, explorer.tests);
            if (failed === false) continue;
            scores.forEach(({ key, read, edges }, i) => {
                const value = read(photo);
                if (Number.isNaN(value) || (failed !== null && failed !== key)) return;
                bins[i][binIndex(value, edges)] += 1;
            });
        }
        return bins;
    });

    const histograms = $derived(
        scores.map(({ id, key, family, edges }, i): HistogramRow => {
            const range = explorer.range(key);
            return {
                id,
                label: scoreLabel(id),
                color: familyColor(family),
                family: family.label,
                bins: selectionBins[i],
                base: libraryBins[i],
                edges,
                picked: range ? rangeToBins(range, edges) : null,
            };
        })
    );

    function pickRange(id: string, bins: [number, number] | null) {
        const score = scores.find((candidate) => candidate.id === id);
        if (!score) return;
        explorer.filter(score.key, bins && binsToRange(bins[0], bins[1], score.edges), 'bar');
    }

    // --- The hovered photo ------------------------------------------------------

    /** Under the pointer, in the constellation or the strip: marked on every histogram. */
    let hovered = $state.raw<PhotoBasePoint | null>(null);
    /** Where it sits on each one, as a share of its width. */
    const markers = $derived.by(() => {
        const photo = hovered;
        if (!photo) return {};
        return Object.fromEntries(
            scores.map(({ id, read, edges }) => {
                const value = read(photo);
                return [id, Number.isNaN(value) ? null : position(value, edges)];
            })
        );
    });

    // --- The selection ------------------------------------------------------------

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        const isVideo = ({ fKind }: PhotoBasePoint) =>
            fKind === 'Video' || fKind === 'Screen recording';
        const videos = points.filter(isVideo).length;
        const favourites = points.filter((photo) => photo.favorite).length;
        return [
            { value: (points.length - videos).toLocaleString(), label: 'photos' },
            { value: videos.toLocaleString(), label: 'videos' },
            { value: favourites.toLocaleString(), label: 'favourites' },
        ];
    });

    /** A few of its photos, evenly through its time, to see what it holds. */
    const previews = $derived.by(() => {
        const { points } = explorer.selection;
        if (points.length <= PREVIEWS) return points;
        const step = points.length / PREVIEWS;
        return Array.from({ length: PREVIEWS }, (_, i) => points[Math.floor((i + 0.5) * step)]);
    });

    function tooltip(photo: PhotoBasePoint) {
        const lines = [`${photo.fKind} · ${formatAt(photo.at)}`];
        if (photo.people.length) lines.push(photo.people.join(', '));
        return { title: photo.filename ?? '', lines };
    }
</script>

<!-- The histograms keep a narrow column whatever the screen: stretched wide, they
     flatten into lines. -->
<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    onHover={(photo) => (hovered = photo)}
    rightName="scores"
    rightWidth="clamp(21rem, 28vw, 27rem)"
>
    {#snippet tooltipPreview(photo: PhotoBasePoint)}
        <PhotoThumb uuid={photo.uuid} fit="contain" />
    {/snippet}

    {#snippet right()}
        <ExplorerPanel label="Scores" stackedHeight="34rem">
            <ScoreHistograms rows={histograms} {markers} onPick={pickRange} />
        </ExplorerPanel>
        {#if previews.length}
            <aside class="previews" aria-label="Photos of the selection">
                <h3>In the selection</h3>
                <div class="grid">
                    {#each previews as photo (photo.uuid)}
                        <span
                            class="preview"
                            role="presentation"
                            onmouseenter={() => (hovered = photo)}
                            onmouseleave={() => (hovered = null)}
                        >
                            <PhotoThumb uuid={photo.uuid} label={photo.filename ?? ''} />
                        </span>
                    {/each}
                </div>
                {#if !photoPreviews.available}
                    <p class="note">
                        Drop the whole Photos library, not its database alone, to see the pictures.
                    </p>
                {/if}
            </aside>
        {/if}
    {/snippet}
</ExplorerShell>

<style>
    .previews {
        flex: none;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        padding: 0.75rem 1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    h3 {
        font-size: 0.875rem;
        font-weight: 600;
    }

    .grid {
        display: grid;
        grid-template-columns: repeat(8, minmax(0, 1fr));
        gap: 4px;
    }

    .preview {
        display: block;
        aspect-ratio: 1;
        border-radius: 4px;
        overflow: hidden;
    }

    .preview:hover {
        outline: 2px solid var(--module-peak);
        outline-offset: 1px;
    }

    .note {
        font-size: 0.75rem;
        color: hsl(var(--muted-foreground));
    }
</style>
