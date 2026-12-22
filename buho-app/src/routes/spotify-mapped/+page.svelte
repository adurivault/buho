<script lang="ts">
    // Beside the replay, across modules: every track played, message sent or
    // received and Google activity, a mark where you were when it happened.
    // Like the replay, it holds no data of its own: everything is placed on
    // the days' tracks.
    import OwlLogo from '#lib/components/OwlLogo.svelte';
    import ImportDialog from '#lib/components/ImportDialog.svelte';
    import ImportStatus from '#lib/components/ImportStatus.svelte';
    import CalendarHeader from '#lib/components/calendar/CalendarHeader.svelte';
    import AcrossEmpty from '#lib/components/calendar/AcrossEmpty.svelte';
    import MappedMap from '#lib/components/calendar/MappedMap.svelte';
    import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
    import { trackEvent } from '#lib/analytics.ts';
    import type { LoadedModules } from '#lib/data/queries/calendarQueries.ts';
    import {
        getDayRaceSegments,
        getDays,
        type DayRaceSegmentRows,
    } from '#lib/data/queries/positionsQueries.ts';
    import type { DayRow } from '#lib/data/geo/daysDataset.ts';
    import { getMappedSources } from '#lib/data/queries/mappedQueries.ts';
    import { buildDayRaceDataset } from '#lib/visualizations/dayRaceData.ts';
    import {
        MAPPED_LAYERS,
        placeAll,
        type MappedSources,
        type PlacedLayers,
    } from '#lib/calendar/mapped.ts';

    let segments = $state.raw<DayRaceSegmentRows | null>(null);
    let days = $state.raw<DayRow[] | null>(null);
    let sources = $state.raw<MappedSources | null>(null);
    /**
     * What the map draws, and the rows it was built from. It stays on the
     * previous ones until the next are read, so the map is not torn down in
     * between.
     */
    let view = $state.raw<{ placed: PlacedLayers; sources: MappedSources } | null>(null);

    let dialogOpen = $state(false);
    let dialogFocus = $state<ModuleId | undefined>(undefined);
    let building = $state(false);

    const loaded = $derived<LoadedModules>({ ...dataStore.loaded });
    const anyLoaded = $derived(DATA_MODULES.some((module) => loaded[module.id]));
    const ready = $derived(anyLoaded && !dataStore.isLoading);
    /** The modules with marks to place, loaded. */
    const layers = $derived(MAPPED_LAYERS.filter((layer) => loaded[layer]));
    /**
     * What is missing before anything can be placed, in the order it is asked
     * for: the positions, and something to place on them.
     */
    const missing = $derived<ModuleId[]>([
        ...(loaded.positions ? [] : (['positions'] as const)),
        ...(layers.length ? [] : MAPPED_LAYERS),
    ]);
    const placedCount = $derived(
        view ? MAPPED_LAYERS.reduce((sum, layer) => sum + (view!.placed[layer]?.count ?? 0), 0) : 0
    );

    // The days' tracks, read again whenever the days are rebuilt.
    let positionsCount = 0;
    $effect(() => {
        const version = geoEnrichment.daysVersion;
        if (!ready || !loaded.positions || version === 0) return;
        const run = ++positionsCount;
        void (async () => {
            const [nextSegments, nextDays] = await Promise.all([getDayRaceSegments(), getDays()]);
            if (run !== positionsCount) return;
            segments = nextSegments;
            days = nextDays;
        })();
    });

    // The marks, read again whenever an export comes or goes.
    let sourcesCount = 0;
    $effect(() => {
        if (!ready || !layers.length) return;
        const modules = loaded;
        void dataStore.inventory;
        const run = ++sourcesCount;
        void (async () => {
            const next = await getMappedSources(modules);
            if (run === sourcesCount) sources = next;
        })();
    });

    $effect(() => {
        if (!segments || !days || !sources) return;
        const { tracks } = buildDayRaceDataset(segments, days);
        view = { placed: placeAll(tracks, sources), sources };
    });

    function openImport(module?: ModuleId) {
        trackEvent('import-open', module ? { module } : {});
        dialogFocus = module;
        dialogOpen = true;
    }

    /** Every sample there is, as on the calendar: behind a dynamic import. */
    async function loadDemoData() {
        building = true;
        try {
            const { loadEveryDemo } = await import('#lib/demo/load.ts');
            await loadEveryDemo();
        } finally {
            building = false;
        }
    }

    const ADD_LABEL: Partial<Record<ModuleId, string>> = {
        positions: 'Add positions',
        listening: 'Add listening',
        messages: 'Add messages',
        activity: 'Add Google activity',
    };
</script>

<ImportDialog bind:open={dialogOpen} onClose={() => (dialogOpen = false)} focus={dialogFocus} />

<div class="calendar-page">
    <CalendarHeader
        title="Spotify Mapped"
        icon="folded-map"
        {anyLoaded}
        importing={!!dataStore.loading}
        onAdd={() => openImport()}
    />

    <ImportStatus />

    {#if !anyLoaded}
        <AcrossEmpty page="mapped" onDemo={loadDemoData} {building} />
    {:else}
        <main class="mapped-main">
            {#if missing.length}
                <div class="note">
                    <p>
                        Spotify Mapped puts every track you played, every message and every Google
                        activity on the map, where you were when it happened. It needs your
                        positions, and your listening, messages or Google activity to place on them.
                    </p>
                    <div class="adds">
                        {#each missing as module (module)}
                            <button type="button" class="add" onclick={() => openImport(module)}>
                                {ADD_LABEL[module]}
                            </button>
                        {/each}
                    </div>
                </div>
            {:else if view && placedCount > 0}
                <MappedMap placed={view.placed} sources={view.sources} />
            {:else if view}
                <p class="note">
                    None of your plays, messages or Google activity falls on a day with positions,
                    so there is nowhere to put them.
                </p>
            {:else}
                <p class="note">Placing your plays, messages and Google activity…</p>
            {/if}

            <footer class="calendar-foot">
                <OwlLogo size={18} />
                Nothing is uploaded. It all runs in your browser.
            </footer>
        </main>
    {/if}
</div>

<style>
    .calendar-page {
        min-height: 100%;
        display: flex;
        flex-direction: column;
        color: hsl(var(--foreground));
        background: hsl(var(--background));
    }

    .mapped-main {
        width: 100%;
        max-width: 1760px;
        box-sizing: border-box;
        margin: 0 auto;
        padding: 24px 40px 72px;
        display: flex;
        flex-direction: column;
        gap: 36px;
    }

    .note {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 12px;
        max-width: 60ch;
        margin: 0;
        color: hsl(var(--muted-foreground));
    }

    .note p {
        margin: 0;
    }

    .adds {
        display: flex;
        gap: 0.5rem;
        flex-wrap: wrap;
    }

    .add {
        border: 1px solid hsl(var(--border));
        background: hsl(var(--secondary) / 0.45);
        color: hsl(var(--foreground));
        border-radius: var(--radius-pill);
        padding: 0.35rem 0.9rem;
        font: inherit;
        cursor: pointer;
    }

    .calendar-foot {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-top: 20px;
        border-top: 1px solid hsl(var(--border));
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    @media (max-width: 767px) {
        .mapped-main {
            padding: 16px 16px 48px;
        }
    }
</style>
