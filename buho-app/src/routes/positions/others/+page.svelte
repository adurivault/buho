<script lang="ts">
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
    import {
        getMonthlyDurationByCountry,
        getMonthlyDurationByRegion,
        getDays,
        getDayRaceSegments,
        type MonthlyDurationData,
        type DayRaceSegmentRows,
    } from '#lib/data/queries/positionsQueries.ts';
    import type { DayRow } from '#lib/data/geo/daysDataset.ts';
    import { getZoneRollup } from '#lib/data/queries/geoQueries.ts';
    import type { ZoneRollupRow } from '#lib/visualizations/zoneChoropleth.ts';
    import ZoneChoroplethMap from '#lib/components/visualizations/guide/ZoneChoroplethMap.svelte';
    import DistanceCalendar from '#lib/components/visualizations/guide/DistanceCalendar.svelte';
    import DailyDistanceScatter from '#lib/components/visualizations/guide/DailyDistanceScatter.svelte';
    import RelativeTraceRace from '#lib/components/visualizations/guide/RelativeTraceRace.svelte';
    import { hasEpisodicRows } from '#lib/visualizations/relativeTraces.ts';
    import BarChartRace, { type RaceRow } from '#lib/components/visualizations/BarChartRace.svelte';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import { moduleById } from '#lib/data/modules.ts';
    import GuidePage from '#lib/components/guide/GuidePage.svelte';
    import GuideSection from '#lib/components/guide/GuideSection.svelte';

    const dbReady = $derived(dataStore.loaded.positions && !dataStore.isLoading);

    let days = $state<DayRow[]>([]);
    let raceSegments = $state<DayRaceSegmentRows | null>(null);
    let countryRows = $state<RaceRow[]>([]);
    let regionRows = $state<RaceRow[]>([]);
    let zoneRows = $state.raw<ZoneRollupRow[]>([]);

    const toRaceRows = (rows: MonthlyDurationData[]): RaceRow[] =>
        rows.map((r) => ({ month: r.month, name: r.name, value: r.hours }));

    // The raw race segments read the segments table directly, so they are
    // ready as soon as the import unblocks.
    let loaded = false;
    $effect(() => {
        if (!dbReady || loaded) return;
        loaded = true;
        (async () => {
            raceSegments = await getDayRaceSegments();
        })();
    });

    // The daily dataset is built twice — once from the raw segments, once more
    // with the place names — so it lands well before attribution completes.
    let daysLoadedVersion = 0;
    $effect(() => {
        const version = geoEnrichment.daysVersion;
        if (!dbReady || version === 0 || version === daysLoadedVersion) return;
        daysLoadedVersion = version;
        (async () => {
            days = await getDays();
        })();
    });

    // The geo races need the attributed columns, so they wait for the whole
    // enrichment — see `geoEnrichment`.
    let geoLoadedVersion = 0;
    $effect(() => {
        const version = geoEnrichment.version;
        if (!dbReady || version === 0 || version === geoLoadedVersion) return;
        geoLoadedVersion = version;
        (async () => {
            let country: MonthlyDurationData[];
            let region: MonthlyDurationData[];
            [country, region, zoneRows] = await Promise.all([
                getMonthlyDurationByCountry(),
                getMonthlyDurationByRegion(),
                getZoneRollup(),
            ]);
            countryRows = toRaceRows(country);
            regionRows = toRaceRows(region);
        })();
    });

    const formatHours = (h: number) => `${h.toFixed(0)}h`;

    // Whether there are watch outings to trace. A scan of every row, so it is
    // answered once per load rather than on every render.
    const hasEpisodic = $derived(raceSegments ? hasEpisodicRows(raceSegments) : false);

    /** Enrichment still running: the day-based sections are waiting on it. */
    const geoPending = $derived(!geoEnrichment.ready && !geoEnrichment.failed);
</script>

{#snippet geoPendingNote()}
    <p class="empty" role="status">
        Preparing your location data… <span class="pending-detail">
            {geoEnrichment.state?.message ?? 'Locating your points'}
        </span>
    </p>
{/snippet}

<GuidePage>
    {#if !dbReady}
        <ModuleEmptyState module={moduleById('positions')} />
    {:else}
        <header class="others-head">
            <h1>More charts</h1>
            <p>Your time by country and region, and how far you went each day.</p>
        </header>

        {#if raceSegments && hasEpisodic}
            <GuideSection
                id="maps-activity-shapes"
                title="Every outing from the same start"
                hint="One trace per recorded activity, all moved to start from the same point at the same moment, whatever the time of day. Starts within a hundred metres of each other count as the same place. The clock is the time since the start; past the mark on the bar it runs faster, to get through the few outings longer than the rest."
            >
                <RelativeTraceRace {days} segments={raceSegments} mode="activities" />
            </GuideSection>
        {/if}

        <GuideSection
            id="maps-zone-choropleth"
            title="Where your time went"
            hint="Zoom in to go from countries to regions, then to departments and arrondissements, or their equivalents. Click a zone to fly to it."
        >
            <p class="sub">
                The darker the zone, the more time you spent there. Zoom into a country to see its
                regions.
            </p>
            {#if zoneRows.length}
                <div class="bleed">
                    <ZoneChoroplethMap rows={zoneRows} />
                </div>
            {:else if geoPending}
                {@render geoPendingNote()}
            {:else}
                <p class="empty">No position to place on the map.</p>
            {/if}
        </GuideSection>

        <BarChartRace
            trackId="maps-country-race"
            title="Time spent by country"
            hint="A running total of hours per country, month by month. A bar stops
            growing while you are somewhere else."
            rows={countryRows}
            formatValue={formatHours}
            ariaLabel="Bar chart race of cumulative time spent by country"
            loadingLabel="Loading country race…"
        />

        <BarChartRace
            trackId="maps-region-race"
            title="Time spent by region"
            hint="The same running total, by region or state."
            rows={regionRows}
            formatValue={formatHours}
            ariaLabel="Bar chart race of cumulative time spent by region"
            loadingLabel="Loading region race…"
        />

        <GuideSection
            id="maps-distance-calendar"
            title="Kilometres per day"
            hint="One square per day, darker the farther you went. Grey squares are days with no distance recorded."
        >
            {#if days.length}
                <DistanceCalendar data={days} />
            {:else if geoPending}
                {@render geoPendingNote()}
            {:else}
                <p class="empty">No day with positions here.</p>
            {/if}
        </GuideSection>

        <GuideSection
            id="maps-daily-scatter"
            title="Your days, by any two measures"
            hint="One dot per day. Pick what each axis measures: kilometres, average speed, the time you left or came back, the number of new places. The colour can be the city you started from, the weekday or the date."
        >
            {#if days.length}
                <div class="bleed">
                    <DailyDistanceScatter data={days} />
                </div>
            {:else if geoPending}
                {@render geoPendingNote()}
            {:else}
                <p class="empty">No day with positions here.</p>
            {/if}
        </GuideSection>
    {/if}
</GuidePage>

<style>
    .others-head h1 {
        margin: 0 0 0.4rem;
        font-size: var(--text-title);
    }

    .others-head p {
        margin: 0;
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
    }

    /* Only what is specific to this page; the rest comes from GuidePage. */
    .pending-detail {
        opacity: 0.7;
        font-variant-numeric: tabular-nums;
    }
</style>
