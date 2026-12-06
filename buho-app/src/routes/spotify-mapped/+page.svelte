<script lang="ts">
    // Beside the replay, across modules: every track played, a dot where you
    // were when it started, by artist. Like the replay, it holds no data of its
    // own: the plays are placed on the days' tracks.
    import OwlLogo from '#lib/components/OwlLogo.svelte';
    import ImportDialog from '#lib/components/ImportDialog.svelte';
    import ImportStatus from '#lib/components/ImportStatus.svelte';
    import CalendarHeader from '#lib/components/calendar/CalendarHeader.svelte';
    import AcrossEmpty from '#lib/components/calendar/AcrossEmpty.svelte';
    import ListeningMap from '#lib/components/calendar/ListeningMap.svelte';
    import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { trackEvent } from '#lib/analytics.ts';
    import {
        getDayRaceSegments,
        getDays,
        type DayRaceSegmentRows,
        type DayRecord,
    } from '#lib/data/queries/positionsQueries.ts';
    import { getMappedPlays } from '#lib/data/queries/mappedQueries.ts';
    import { buildDayRaceDataset } from '#lib/visualizations/dayRaceData.ts';
    import { buildMapped, type MappedDataset, type MappedPlayRows } from '#lib/calendar/mapped.ts';

    let segments = $state.raw<DayRaceSegmentRows | null>(null);
    let days = $state.raw<DayRecord[] | null>(null);
    let plays = $state.raw<MappedPlayRows | null>(null);
    /**
     * What the map draws, and the rows it was built from. It stays on the
     * previous ones until the next are read, so the map is not torn down in
     * between.
     */
    let view = $state.raw<{ mapped: MappedDataset; plays: MappedPlayRows } | null>(null);

    let dialogOpen = $state(false);
    let dialogFocus = $state<ModuleId | undefined>(undefined);
    let building = $state(false);

    const loaded = $derived({ ...dataStore.loaded });
    const anyLoaded = $derived(DATA_MODULES.some((module) => loaded[module.id]));
    const ready = $derived(anyLoaded && !dataStore.isLoading);
    /** What is missing before anything can be placed, in the order it is asked for. */
    const missing = $derived(
        (['listening', 'positions'] as const).filter((module) => !loaded[module])
    );

    // The days' tracks, read again whenever the days are rebuilt.
    let positionsCount = 0;
    $effect(() => {
        const version = dataStore.daysVersion;
        if (!ready || !loaded.positions || version === 0) return;
        const run = ++positionsCount;
        void (async () => {
            const [nextSegments, nextDays] = await Promise.all([getDayRaceSegments(), getDays()]);
            if (run !== positionsCount) return;
            segments = nextSegments;
            days = nextDays;
        })();
    });

    // The plays, read again whenever an export comes or goes.
    let playsCount = 0;
    $effect(() => {
        if (!ready || !loaded.listening) return;
        void dataStore.inventory;
        const run = ++playsCount;
        void (async () => {
            const next = await getMappedPlays();
            if (run === playsCount) plays = next;
        })();
    });

    $effect(() => {
        if (!segments || !days || !plays) return;
        const { tracks } = buildDayRaceDataset(segments, days);
        view = { mapped: buildMapped(tracks, plays), plays };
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
            const { loadDemo } = await import('#lib/demo/load.ts');
            for (const module of DATA_MODULES) {
                if (module.hasDemo) await loadDemo(module.id);
            }
        } finally {
            building = false;
        }
    }

    const ADD_LABEL: Record<(typeof missing)[number], string> = {
        listening: 'Add listening',
        positions: 'Add positions',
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
                        Spotify Mapped puts every track you played on the map, where you were when
                        it started, coloured by artist. It needs your listening, and your positions
                        to place it.
                    </p>
                    <div class="adds">
                        {#each missing as module (module)}
                            <button type="button" class="add" onclick={() => openImport(module)}>
                                {ADD_LABEL[module]}
                            </button>
                        {/each}
                    </div>
                </div>
            {:else if view && view.mapped.count > 0}
                <ListeningMap mapped={view.mapped} plays={view.plays} />
            {:else if view}
                <p class="note">
                    None of your plays falls on a day with positions, so there is nowhere to put
                    them.
                </p>
            {:else}
                <p class="note">Placing your plays…</p>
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
