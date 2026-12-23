<script lang="ts">
    // Beside the calendar, across modules: every day there is at once on the
    // map, with the messages, music and Google activity of each day marked where
    // they happened, and the days asleep told apart from those awake. Like the calendar, it holds no data of its own.
    import OwlLogo from '#lib/components/OwlLogo.svelte';
    import ImportDialog from '#lib/components/ImportDialog.svelte';
    import ImportStatus from '#lib/components/ImportStatus.svelte';
    import CalendarHeader from '#lib/components/calendar/CalendarHeader.svelte';
    import AcrossEmpty from '#lib/components/calendar/AcrossEmpty.svelte';
    import ReplayMap from '#lib/components/calendar/ReplayMap.svelte';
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
    import { getReplayEvents } from '#lib/data/queries/replayQueries.ts';
    import { getNights } from '#lib/data/queries/sleepQueries.ts';
    import type { Night } from '#lib/calendar/nights.ts';
    import { buildDayRaceDataset, type DayRaceDataset } from '#lib/visualizations/dayRaceData.ts';
    import {
        buildReplay,
        REPLAY_LAYERS,
        type ReplayDataset,
        type ReplayEventRows,
    } from '#lib/calendar/replay.ts';

    let segments = $state.raw<DayRaceSegmentRows | null>(null);
    let days = $state.raw<DayRow[] | null>(null);
    let events = $state.raw<ReplayEventRows | null>(null);
    let nights = $state.raw<Night[]>([]);
    /**
     * What the map plays: the days and their events. It stays on the previous
     * ones until the next are read, so the map is not torn down in between.
     */
    let view = $state.raw<{ days: DayRaceDataset; replay: ReplayDataset } | null>(null);

    let dialogOpen = $state(false);
    let dialogFocus = $state<ModuleId | undefined>(undefined);
    let building = $state(false);

    const loaded = $derived<LoadedModules>({ ...dataStore.loaded });
    const anyLoaded = $derived(DATA_MODULES.some((module) => loaded[module.id]));
    const ready = $derived(anyLoaded && !dataStore.isLoading);
    const layers = $derived(REPLAY_LAYERS.filter((layer) => loaded[layer]));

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

    // The events, read again whenever an export comes or goes.
    let eventsCount = 0;
    $effect(() => {
        if (!ready) return;
        const modules = loaded;
        void dataStore.inventory;
        const run = ++eventsCount;
        void (async () => {
            const [next, slept] = await Promise.all([
                getReplayEvents(modules),
                modules.health ? getNights() : [],
            ]);
            if (run !== eventsCount) return;
            events = next;
            nights = slept;
        })();
    });

    $effect(() => {
        if (!segments || !days || !events) return;
        const tracks = buildDayRaceDataset(segments, days);
        view = { days: tracks, replay: buildReplay(tracks.tracks, events, nights) };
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
</script>

<ImportDialog bind:open={dialogOpen} onClose={() => (dialogOpen = false)} focus={dialogFocus} />

<div class="calendar-page">
    <CalendarHeader
        title="Replay"
        icon="circle-play"
        {anyLoaded}
        importing={!!dataStore.loading}
        onAdd={() => openImport()}
    />

    <ImportStatus />

    {#if !anyLoaded}
        <AcrossEmpty page="replay" onDemo={loadDemoData} {building} />
    {:else}
        <main class="replay-main">
            {#if !loaded.positions}
                <div class="note">
                    <p>
                        The replay plays every day at once on the map, and marks your messages,
                        music and Google activity where they happened. It needs your positions to
                        place them.
                    </p>
                    <button type="button" class="add" onclick={() => openImport('positions')}>
                        Add positions
                    </button>
                </div>
            {:else if view && view.days.tracks.length > 0}
                <ReplayMap days={view.days} replay={view.replay} {layers} />
            {:else if view}
                <p class="note">No positions recorded.</p>
            {:else}
                <p class="note">Laying out your days…</p>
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

    .replay-main {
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
</style>
