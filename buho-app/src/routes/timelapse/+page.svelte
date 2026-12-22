<script lang="ts">
    // Beside the calendar, across modules: the same days, played from the first
    // to the last with the figures that go with each. Like the calendar, it
    // holds no data of its own.
    import OwlLogo from '#lib/components/OwlLogo.svelte';
    import ImportDialog from '#lib/components/ImportDialog.svelte';
    import ImportStatus from '#lib/components/ImportStatus.svelte';
    import CalendarHeader from '#lib/components/calendar/CalendarHeader.svelte';
    import AcrossEmpty from '#lib/components/calendar/AcrossEmpty.svelte';
    import Timelapse from '#lib/components/timelapse/Timelapse.svelte';
    import { DATA_MODULES } from '#lib/data/modules.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
    import { listeningMeasure } from '#lib/stores/listeningMeasure.svelte.ts';
    import { trackEvent } from '#lib/analytics.ts';
    import type { LoadedModules } from '#lib/data/queries/calendarQueries.ts';
    import { getTimelapsePath, getTimelapseRows } from '#lib/data/queries/timelapseQueries.ts';
    import { firstDay, type TimelapseRows } from '#lib/calendar/timelapse.ts';
    import { buildPath, type Path } from '#lib/visualizations/timelapseBoard.ts';
    import { dayMs } from '#lib/utils/dates.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';

    /**
     * What is played, with the measure it was read under. It stays on the
     * previous rows until the next are read, so the film is not cut in between.
     */
    let view = $state.raw<{
        rows: TimelapseRows;
        path: Path | null;
        measure: Measure;
    } | null>(null);
    let failed = $state(false);

    let dialogOpen = $state(false);
    let building = $state(false);

    const loaded = $derived<LoadedModules>({ ...dataStore.loaded });
    const anyLoaded = $derived(DATA_MODULES.some((module) => loaded[module.id]));
    const ready = $derived(anyLoaded && !dataStore.isLoading);

    // Read again whenever an export comes or goes, and once the places are named.
    let readCount = 0;
    $effect(() => {
        if (!ready) return;
        const modules = loaded;
        const measure = listeningMeasure.measure;
        void dataStore.inventory;
        void geoEnrichment.version;
        const run = ++readCount;
        void (async () => {
            try {
                const rows = await getTimelapseRows(modules, measure);
                const first = firstDay(rows);
                const path =
                    rows.coverage.positions && first
                        ? buildPath(await getTimelapsePath(), dayMs(first))
                        : null;
                if (run !== readCount) return;
                view = { rows, path, measure };
                failed = false;
            } catch (error) {
                if (run !== readCount) return;
                console.error('Failed to read the timelapse:', error);
                failed = true;
            }
        })();
    });

    function openImport() {
        trackEvent('import-open', {});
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

<ImportDialog bind:open={dialogOpen} onClose={() => (dialogOpen = false)} />

<div class="calendar-page">
    <CalendarHeader
        title="Timelapse"
        icon="fast-forward"
        {anyLoaded}
        importing={!!dataStore.loading}
        onAdd={openImport}
    />

    <ImportStatus />

    {#if !anyLoaded}
        <AcrossEmpty page="timelapse" onDemo={loadDemoData} {building} />
    {:else}
        <main class="timelapse-main">
            {#if view}
                <Timelapse
                    rows={view.rows}
                    path={view.path}
                    measure={view.measure}
                    waiting={building || dataStore.isLoading}
                />
            {:else if failed}
                <p class="note">Your days could not be read.</p>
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

    .timelapse-main {
        width: 100%;
        max-width: 2100px;
        box-sizing: border-box;
        margin: 0 auto;
        padding: 14px 20px 48px;
        display: flex;
        flex-direction: column;
        gap: 28px;
    }

    .note {
        margin: 0;
        color: hsl(var(--muted-foreground));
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
        .timelapse-main {
            padding: 12px 12px 48px;
        }
    }
</style>
