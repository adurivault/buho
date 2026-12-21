<script lang="ts">
    import { onDestroy, untrack } from 'svelte';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photosExplorerFilters } from '#lib/stores/photosExplorerFilters.svelte.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import {
        getPhotoBasePoints,
        getPhotoTimeDomain,
        type PhotoBasePoint,
    } from '#lib/data/queries/photosQueries.ts';
    import {
        breakdowns,
        dowLabel,
        markMatched,
        soleFailure,
        topNSlices,
        valueTests,
        inWindow,
        type CrossfilterTest,
        type DimensionSlice,
        type ValueDimension,
    } from '#lib/explorer/crossfilter.ts';
    import { firstFilterValue } from '#lib/utils/filters.ts';
    import { stickyColor } from '#lib/utils/dimensionColors.ts';
    import { SCORE_FAMILIES, familyColor, scoreLabel, storedPhotos } from '#lib/photos/scores.ts';
    import {
        binIndex,
        binsToRange,
        equalEdges,
        position,
        inRange,
        rangeToBins,
        scoreDomain,
    } from '#lib/photos/histograms.ts';
    import { PHOTO_SCORES, type PhotoScoreId } from '#lib/types/photos.ts';
    import type { NumericRangeFilterValue } from '#lib/types/filters.ts';
    import ExplorerIndicators, {
        type Indicator,
    } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanels from '#lib/components/visualizations/ExplorerPanels.svelte';
    import ClearFiltersButton from '#lib/components/visualizations/ClearFiltersButton.svelte';
    import ConstellationChart from '#lib/components/visualizations/ConstellationChart.svelte';
    import DimensionPie from '#lib/components/visualizations/DimensionPie.svelte';
    import LoadingOverlay from '#lib/components/LoadingOverlay.svelte';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import PhotoThumb from '#lib/components/photos/PhotoThumb.svelte';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import ScoreHistograms, {
        type HistogramRow,
    } from '#lib/components/photos/ScoreHistograms.svelte';

    /**
     * Every photo and video as a dot — its day across, its hour down — with a
     * small histogram per score beside and the pies under, all filtering one
     * another. Like every Explorer, the points are read once and filtered in
     * memory.
     */

    const module = moduleById('photos');
    const MATCHED_COLOR = $derived.by(() => {
        void themeStore.theme;
        return peakColor('photos');
    });

    let basePoints = $state.raw<PhotoBasePoint[]>([]);
    let matchVersion = $state(0);
    let pieSlices = $state<Record<string, DimensionSlice[]>>({});
    let histogramRows = $state<HistogramRow[]>([]);
    let tiles = $state({ photos: 0, videos: 0, favourites: 0 });
    /** A few photos of the selection, spread over its time, to see what it holds. */
    let previews = $state.raw<PhotoBasePoint[]>([]);
    /** The photo under the pointer, in the constellation or the strip: marked on every histogram. */
    let hovered = $state<string | null>(null);
    const byUuid = $derived(new Map(basePoints.map((p) => [p.uuid, p])));
    /** Where the hovered photo sits on each histogram, as a share of its width. */
    const markers = $derived.by(() => {
        const point = hovered ? byUuid.get(hovered) : undefined;
        const out: Record<string, number | null> = {};
        if (!point) return out;
        for (const measure of measures) {
            const value = measure.get(point);
            out[measure.id] = Number.isNaN(value) ? null : position(value, measure.edges);
        }
        return out;
    });
    const PREVIEWS = 8;

    let initialLoad = $state(true);
    let containerWidth = $state(0);
    let containerHeight = $state(0);
    let viewportHeight = $state(0);
    let timeDomain = $state<[number, number] | null>(null);
    let viewTimeDomain = $state.raw<[number, number] | null>(null);
    let viewHourDomain = $state.raw<[number, number] | null>(null);

    const pieSize = $derived(Math.max(56, Math.min(120, Math.round(viewportHeight * 0.1) - 20)));
    const activeFilters = $derived(photosExplorerFilters.activeFilters);
    const dbReady = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));

    // --- Pies -----------------------------------------------------------------
    type Dim = ValueDimension<PhotoBasePoint> & { label: string; format?: (v: string) => string };
    const PIE_DIMS: Dim[] = [
        { key: 'kind', field: 'fKind', label: 'Kind' },
        { key: 'opened', field: 'fOpened', label: 'Opened' },
        { key: 'origin', field: 'fOrigin', label: 'Added by' },
        { key: 'camera', field: 'fCamera', label: 'Camera' },
        { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
        { key: 'year', field: 'year', label: 'Year' },
    ];
    /** Enough for the Opened pie's every slice. */
    const TOP_N = 12;

    // --- Histograms -------------------------------------------------------------
    /** Bins per score histogram: enough to see a shape, few enough to pick by hand. */
    const BINS = 20;
    const RANGE_PREFIX = 'range:';
    const scoreIndex = new Map(PHOTO_SCORES.map(({ id }, i) => [id, i]));

    /** One histogram: what it measures on a photo, and its bins. */
    interface Measure {
        id: string;
        label: string;
        family: string;
        color: () => string;
        edges: number[];
        get: (p: PhotoBasePoint) => number;
    }

    /** Every score this library carries, family by family. */
    let measures = $state.raw<Measure[]>([]);

    function prepareMeasures(points: PhotoBasePoint[]) {
        const out: Measure[] = [];
        for (const family of SCORE_FAMILIES) {
            for (const id of family.scores) {
                const index = scoreIndex.get(id)!;
                const domain = scoreDomain(points.map((p) => p.scores[index]));
                if (!domain) continue;
                out.push({
                    id,
                    label: scoreLabel(id as PhotoScoreId),
                    family: family.label,
                    color: () => familyColor(family),
                    edges: equalEdges(domain, BINS),
                    get: (p) => p.scores[index],
                });
            }
        }
        measures = out;
    }

    /** The ranges picked, by histogram. */
    const ranges = $derived.by(() => {
        const out = new Map<string, NumericRangeFilterValue>();
        for (const [key, value] of Object.entries(activeFilters)) {
            if (!key.startsWith(RANGE_PREFIX) || value == null || typeof value !== 'object')
                continue;
            const range = value as NumericRangeFilterValue;
            if ('min' in range && 'max' in range) out.set(key.slice(RANGE_PREFIX.length), range);
        }
        return out;
    });

    function pickRange(id: string, bins: [number, number] | null) {
        const key = RANGE_PREFIX + id;
        const measure = measures.find((m) => m.id === id);
        if (!bins || !measure) {
            photosExplorerFilters.removeFilter(key, 'bar');
            return;
        }
        photosExplorerFilters.setFilter(key, binsToRange(bins[0], bins[1], measure.edges), 'bar');
    }

    /** Every filter as a test: the pies' values, and a range per histogram picked. */
    function filterTests(): CrossfilterTest<PhotoBasePoint>[] {
        const tests = valueTests(activeFilters, PIE_DIMS);
        for (const measure of measures) {
            const range = ranges.get(measure.id);
            if (range) {
                tests.push({
                    key: RANGE_PREFIX + measure.id,
                    pass: (p) => inRange(measure.get(p), range),
                });
            }
        }
        return tests;
    }

    // --- Coloring ---------------------------------------------------------------
    let colorBy = $state<string | null>(null);
    const colorDim = $derived(PIE_DIMS.find((d) => d.key === colorBy) ?? null);
    const colorCategories = $derived(
        colorBy && colorDim
            ? (pieSlices[colorBy] ?? []).map((s) => ({
                  value: s.value,
                  color: stickyColor(colorBy as string, s.value),
              }))
            : []
    );

    function constellationTooltip(m: Record<string, unknown>) {
        const taken = new Date(String(m.taken).replace(' ', 'T'));
        const lines = [
            `${m.kind} · ${Number.isNaN(taken.getTime()) ? m.taken : taken.toLocaleString()}`,
        ];
        const names = (m.people as string[]) ?? [];
        if (names.length) lines.push(names.join(', '));
        return { title: (m.filename as string) ?? '', lines };
    }

    // --- Recompute ----------------------------------------------------------------
    function computeMatched() {
        markMatched(basePoints, filterTests());
        matchVersion += 1;
    }

    function computeBreakdowns() {
        const tests = filterTests();
        const window = { time: viewTimeDomain, hour: viewHourDomain };
        let photos = 0;
        let videos = 0;
        let favourites = 0;
        const matched: PhotoBasePoint[] = [];

        const totals = breakdowns(basePoints, {
            tests,
            dimensions: PIE_DIMS,
            window,
            onMatch: (p) => {
                if (p.fKind === 'Video' || p.fKind === 'Screen recording') videos += 1;
                else photos += 1;
                if (p.metadata.favorite) favourites += 1;
                matched.push(p);
            },
        });
        // Evenly through the selection, which is in time order.
        const step = matched.length / PREVIEWS;
        previews =
            matched.length <= PREVIEWS
                ? matched
                : Array.from({ length: PREVIEWS }, (_, k) => matched[Math.floor((k + 0.5) * step)]);
        pieSlices = Object.fromEntries(
            PIE_DIMS.map((d) => [d.key, topNSlices(totals[d.key], TOP_N)])
        );

        // The histograms, in one more pass: like the pies, each ignores its
        // own range, so a point counts for one if it passes every other test.
        const bins = measures.map((m) => new Array<number>(m.edges.length - 1).fill(0));
        const base = measures.map((m) => new Array<number>(m.edges.length - 1).fill(0));
        for (const p of basePoints) {
            const failed = soleFailure(p, tests);
            const visible = inWindow(p, window);
            measures.forEach((measure, k) => {
                const value = measure.get(p);
                if (Number.isNaN(value)) return;
                const b = binIndex(value, measure.edges);
                base[k][b] += 1;
                if (!visible || failed === false) return;
                if (failed === null || failed === RANGE_PREFIX + measure.id) bins[k][b] += 1;
            });
        }
        void themeStore.theme;
        histogramRows = measures.map((measure, k) => {
            const range = ranges.get(measure.id);
            return {
                id: measure.id,
                label: measure.label,
                color: measure.color(),
                family: measure.family,
                bins: bins[k],
                base: base[k],
                edges: measure.edges,
                picked: range ? rangeToBins(range, measure.edges) : null,
            };
        });
        tiles = { photos, videos, favourites };
    }

    let raf = 0;
    function scheduleBreakdowns() {
        if (raf) return;
        raf = requestAnimationFrame(() => {
            raf = 0;
            computeBreakdowns();
        });
    }
    onDestroy(() => raf && cancelAnimationFrame(raf));

    let seq = 0;
    async function load() {
        const run = ++seq;
        try {
            const [points, domain] = await Promise.all([
                getPhotoBasePoints(),
                getPhotoTimeDomain(),
            ]);
            if (run !== seq) return;
            timeDomain = domain;
            prepareMeasures(points);
            basePoints = points;
            prevSig = matchSig();
            computeMatched();
        } catch (error) {
            console.error('Error loading the photos:', error);
        } finally {
            if (run === seq) initialLoad = false;
        }
    }

    let readFor = -1;
    $effect(() => {
        const rows = stored;
        if (!dbReady) {
            readFor = -1;
            return;
        }
        if (readFor === rows) return;
        readFor = rows;
        void load();
    });

    const matchSig = () =>
        JSON.stringify([
            ...PIE_DIMS.map((d) => activeFilters[d.key] ?? null),
            [...ranges.entries()],
        ]);
    let prevSig = '';
    $effect(() => {
        if (!dbReady) return;
        const sig = matchSig();
        untrack(() => {
            if (sig === prevSig || basePoints.length === 0) return;
            prevSig = sig;
            computeMatched();
        });
    });

    $effect(() => {
        void basePoints;
        void matchVersion;
        void viewTimeDomain;
        void viewHourDomain;
        void themeStore.theme;
        if (!dbReady) return;
        scheduleBreakdowns();
    });

    const indicators = $derived<Indicator[]>([
        { value: tiles.photos.toLocaleString(), label: 'photos' },
        { value: tiles.videos.toLocaleString(), label: 'videos' },
        { value: tiles.favourites.toLocaleString(), label: 'favourites' },
    ]);
</script>

<svelte:window bind:innerHeight={viewportHeight} />

<div class="explorer-page">
    {#if !dbReady}
        <ModuleEmptyState {module} />
    {:else}
        <div class="header-bar">
            <ExplorerIndicators items={indicators} />
            <div class="header-tools">
                {#if photosExplorerFilters.hasActiveFilters}
                    <ClearFiltersButton onclick={() => photosExplorerFilters.clearAll()} />
                {/if}
            </div>
        </div>

        <!-- The histograms keep a narrow column whatever the screen: stretched
             wide, they flatten into lines. -->
        <ExplorerPanels
            module="photos"
            label="Photos explorer layout"
            rightName="scores"
            rightWidth="clamp(21rem, 28vw, 27rem)"
        >
            {#snippet left()}
                <article class="panel constellation" aria-label="Every photo, by day and hour">
                    <div
                        class="constellation-host"
                        bind:clientWidth={containerWidth}
                        bind:clientHeight={containerHeight}
                    >
                        {#if initialLoad}
                            <div class="loading">
                                <LoadingOverlay message="Laying out the photos..." />
                            </div>
                        {:else if containerWidth > 0 && containerHeight > 0}
                            <ConstellationChart
                                data={basePoints}
                                {matchVersion}
                                width={containerWidth}
                                height={containerHeight}
                                {timeDomain}
                                colorField={colorDim?.field ?? null}
                                {colorCategories}
                                matchedColor={MATCHED_COLOR}
                                formatTooltip={constellationTooltip}
                                bind:viewTimeDomain
                                bind:viewHourDomain
                                onHover={(meta) => (hovered = meta ? String(meta.uuid) : null)}
                            >
                                {#snippet tooltipPreview(meta)}
                                    <PhotoThumb uuid={String(meta.uuid)} fit="contain" />
                                {/snippet}
                            </ConstellationChart>
                        {/if}
                    </div>
                </article>
            {/snippet}

            {#snippet right()}
                <div class="side">
                    <aside class="panel scores" aria-label="Scores">
                        {#if !initialLoad}
                            <ScoreHistograms rows={histogramRows} {markers} onPick={pickRange} />
                        {/if}
                    </aside>
                    {#if !initialLoad && previews.length}
                        <aside class="panel previews" aria-label="Photos of the selection">
                            <h3>In the selection</h3>
                            <div class="preview-grid">
                                {#each previews as point (point.uuid)}
                                    <span
                                        class="preview"
                                        role="presentation"
                                        onmouseenter={() => (hovered = point.uuid)}
                                        onmouseleave={() => (hovered = null)}
                                    >
                                        <PhotoThumb
                                            uuid={point.uuid}
                                            label={String(point.metadata.filename ?? '')}
                                        />
                                    </span>
                                {/each}
                            </div>
                            {#if !photoPreviews.available}
                                <p class="note">
                                    Drop the whole Photos library, not its database alone, to see
                                    the pictures.
                                </p>
                            {/if}
                        </aside>
                    {/if}
                </div>
            {/snippet}
        </ExplorerPanels>

        {#if !initialLoad}
            <section class="dimensions-row" aria-label="Breakdowns">
                {#each PIE_DIMS as pd (pd.key)}
                    <DimensionPie
                        title={pd.label}
                        filterKey={pd.key}
                        slices={pieSlices[pd.key] ?? []}
                        size={pieSize}
                        format={pd.format}
                        sliceValue={(s) => s.plays}
                        formatValue={(v) => `${Math.round(v).toLocaleString()} photos`}
                        selectedValue={firstFilterValue(activeFilters, pd.key)}
                        onSelect={(v) =>
                            v === null
                                ? photosExplorerFilters.removeFilter(pd.key, 'pie')
                                : photosExplorerFilters.setFilter(pd.key, v, 'pie')}
                        colorByEnabled
                        colorByActive={colorBy === pd.key}
                        onToggleColorBy={() => (colorBy = colorBy === pd.key ? null : pd.key)}
                    />
                {/each}
            </section>
        {/if}
    {/if}
</div>

<style>
    .explorer-page {
        height: 100%;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1rem;
        background: var(--bg-primary, hsl(var(--background)));
        color: hsl(var(--foreground));
    }

    .header-bar {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.65rem 1.25rem;
    }

    .header-tools {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 0.75rem;
    }

    .panel {
        min-height: 0;
        border: 1px solid var(--border, hsl(var(--border)));
        border-radius: var(--radius-lg);
        background: var(--bg-secondary, hsl(var(--card)));
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .constellation {
        min-width: 0;
    }

    .constellation-host {
        width: 100%;
        flex: 1;
        min-height: 0;
    }

    .loading {
        position: relative;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .side {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }

    .scores {
        flex: 1;
        min-height: 0;
        overflow: hidden;
    }

    .previews {
        flex: none;
        gap: 0.5rem;
        padding: 0.75rem 1rem;
    }

    .previews h3 {
        font-size: 0.875rem;
        font-weight: 600;
    }

    .preview-grid {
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

    .dimensions-row {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem 1.25rem;
        padding: 0.75rem 1rem;
        border: 1px solid var(--border, hsl(var(--border)));
        border-radius: var(--radius-lg);
        background: var(--bg-secondary, hsl(var(--card)));
    }

    @media (max-width: 1023px) {
        .explorer-page {
            height: auto;
            min-height: 100%;
        }

        .constellation-host {
            min-height: 26rem;
        }

        .scores {
            min-height: 34rem;
        }
    }
</style>
