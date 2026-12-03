<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { LocalFilterStore } from '#lib/stores/localFilters.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { SITE_URL } from '#lib/seo.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideNote from '#lib/components/guide/GuideNote.svelte';
    import GuideStart from '#lib/components/guide/GuideStart.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';
    import SunburstExplorer from '#lib/components/visualizations/SunburstExplorer.svelte';
    import SpeedDistributionChart from '#lib/components/visualizations/guide/SpeedDistributionChart.svelte';
    import ReplayMap from '#lib/components/calendar/ReplayMap.svelte';
    import RelativeTraceRace from '#lib/components/visualizations/guide/RelativeTraceRace.svelte';
    import TraceShapes from '#lib/components/visualizations/guide/TraceShapes.svelte';

    import {
        getDayRaceSegments,
        getDays,
        getSpeedDistribution,
        type DayRaceSegmentRows,
        type DayRecord,
        type SpeedDistribution,
    } from '#lib/data/queries/positionsQueries.ts';
    import {
        getDayPoints,
        getRandomPoint,
        getTimelineSummary,
        getZoneHours,
        type DayPoint,
        type RandomPoint,
        type TimelineSummary,
        type ZoneHours,
    } from '#lib/data/queries/positionsGuideQueries.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import { hasContinuousRows } from '#lib/visualizations/relativeTraces.ts';
    import { buildDayRaceDataset } from '#lib/visualizations/dayRaceData.ts';
    import { buildReplay } from '#lib/calendar/replay.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import {
        EXAMPLE_ENTRIES,
        ZONE_KEY_BY_DEPTH,
        ZONE_OTHER_LABELS,
        dailyKm,
        dayKm,
        fileOutline,
        focusDay,
        formatHours,
        formatKm,
        geoString,
        pointMarks,
        timelineListing,
        zoneTree,
    } from '#lib/visualizations/positionsGuide.ts';

    /**
     * What a Google Timeline export holds, read the way it is built: the file,
     * one point of it, one day of points, then every day, and what all of them
     * add up to.
     *
     * Short sentences between figures. Every sentence holds for any Timeline
     * and is rendered on the server for whoever arrives from a search; the
     * reader's own figures sit apart, in the notes.
     */

    const positions = moduleById('positions');

    const STEPS = [
        { id: 'positions-file', title: 'The file', part: 'The file' },
        { id: 'positions-kinds', title: 'Three kinds of entry' },
        { id: 'positions-point', title: 'One point', part: 'Zoom in' },
        { id: 'positions-day', title: 'One day, rebuilt' },
        { id: 'positions-days', title: 'Every day', part: 'Zoom out' },
        { id: 'positions-totals', title: 'Totals' },
        { id: 'positions-zones', title: 'Where your time went' },
        { id: 'positions-speed', title: 'How fast you move' },
        { id: 'positions-replay', title: 'Every day at once' },
        { id: 'positions-shapes', title: 'The shape of your days' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Inside a Google Timeline export';
    const DESCRIPTION =
        'What a Google Maps Timeline export holds: visits, activities and the timelinePath points your phone recorded, read point by point, then day by day.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/positions/guide`,
        about: { '@type': 'Thing', name: 'Google Maps Timeline export' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    const entries = timelineListing(EXAMPLE_ENTRIES);

    /** The example's second point, as the step about one point shows it before any export. */
    const EXAMPLE_POINT = { lat: 48.862, lon: 2.33, at: '2024-03-01 08:45:00' };

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.positions && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('positions'));
    const noteLabel = $derived(sample ? 'In the sample' : 'In your export');
    /** Attribution still running: the zones wait for it. */
    const geoPending = $derived(
        hasData && !dataStore.geoReady && dataStore.geo?.status !== 'failed'
    );

    let sampling = $state(false);

    /** The sample is built on request and behind a dynamic import, as on the welcome. */
    async function loadSample() {
        sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo('positions');
        } finally {
            sampling = false;
        }
    }

    let loaded = $state(false);
    let summary = $state<TimelineSummary | null>(null);
    let speed = $state<SpeedDistribution | null>(null);
    let raceSegments = $state.raw<DayRaceSegmentRows | null>(null);
    let point = $state<RandomPoint | null>(null);
    let days = $state.raw<DayRecord[]>([]);
    let zones = $state.raw<ZoneHours[]>([]);

    // What reads the segments directly is ready as soon as the import unblocks.
    // Dropped when the segments go, read again when they are back.
    let reading = false;
    $effect(() => {
        if (!hasData) {
            loaded = false;
            return;
        }
        if (loaded || reading) return;
        reading = true;
        (async () => {
            try {
                [summary, speed, raceSegments, point] = await Promise.all([
                    getTimelineSummary(),
                    getSpeedDistribution(),
                    getDayRaceSegments(),
                    getRandomPoint(),
                ]);
                loaded = true;
            } finally {
                reading = false;
            }
        })();
    });

    // The daily dataset is built twice, from the raw segments and again with
    // the place names, so it lands well before attribution completes.
    let daysFor = 0;
    $effect(() => {
        const version = dataStore.daysVersion;
        if (!hasData) {
            daysFor = 0;
            days = [];
            return;
        }
        if (version === 0 || version === daysFor) return;
        daysFor = version;
        getDays().then((rows) => {
            if (daysFor === version) days = rows;
        });
    });

    // The zones need the attributed columns, so they wait for the whole enrichment.
    let zonesFor = 0;
    $effect(() => {
        const version = dataStore.geoVersion;
        if (!hasData) {
            zonesFor = 0;
            zones = [];
            return;
        }
        if (version === 0 || version === zonesFor) return;
        zonesFor = version;
        getZoneHours().then((rows) => {
            if (zonesFor === version) zones = rows;
        });
    });

    const ready = $derived(hasData && loaded);
    const daysReady = $derived(hasData && days.length > 0);
    const placeholder = $derived(
        hasData ? 'Reading your export…' : 'Drawn from your export, in this tab, once it is loaded.'
    );

    /* --- one point ------------------------------------------------------------ */

    let drawing = $state(false);
    async function anotherPoint() {
        drawing = true;
        try {
            point = await getRandomPoint();
        } finally {
            drawing = false;
        }
    }

    const shownPoint = $derived(ready && point ? point : EXAMPLE_POINT);
    const pointLines = $derived([
        { value: '{' },
        {
            indent: 1,
            key: 'point',
            value: JSON.stringify(geoString(shownPoint)),
            tone: 'string' as const,
            comma: true,
            note: 'Latitude and longitude',
        },
        {
            indent: 1,
            key: 'durationMinutesOffsetFromStartTime',
            value: '"…"',
            tone: 'string' as const,
            note: 'When, in minutes after the path began',
        },
        { value: '}' },
    ]);

    /* --- one day -------------------------------------------------------------- */

    const dayList = $derived(days.map((record) => record.day).sort());
    let picked = $state<string | null>(null);
    /** The day on screen: the one picked, or a full but ordinary one. */
    const day = $derived(picked && dayList.includes(picked) ? picked : focusDay(days));

    let hovered = $state<string | null>(null);
    let selected = $state<string | null>(null);

    let dayPoints = $state.raw<DayPoint[]>([]);
    let pointsFor: string | null = null;
    $effect(() => {
        const current = day;
        if (!current) {
            pointsFor = null;
            dayPoints = [];
            return;
        }
        if (current === pointsFor) return;
        pointsFor = current;
        hovered = null;
        selected = null;
        getDayPoints(current).then((rows) => {
            if (pointsFor === current) dayPoints = rows;
        });
    });

    const marks = $derived(pointMarks(dayPoints));
    const active = $derived.by(() => {
        const id = hovered ?? selected;
        return id === null ? null : Number(id);
    });

    function openDay(date: string) {
        picked = date;
        document.getElementById('positions-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    /* --- every day, and what they add up to ------------------------------------- */

    const kmTotal = $derived(days.reduce((sum, record) => sum + record.kmTraveled, 0));

    const zoneFilters = new LocalFilterStore();
    const tree = $derived(zoneTree(zones));
    const zonesReady = $derived(hasData && zones.length > 0);

    /** Share of the moving stretches slower than this many km/h. */
    function shareBelow(kmh: number): number {
        if (!speed || speed.totalLegs === 0) return 0;
        return speed.bins.slice(0, kmh).reduce((sum, count) => sum + count, 0) / speed.totalLegs;
    }

    const hasContinuous = $derived(raceSegments ? hasContinuousRows(raceSegments) : false);
    const tracesReady = $derived(daysReady && raceSegments !== null && raceSegments.numRows > 0);

    // Every day at once: the replay's map with the days alone. The replay
    // itself plays the messages, music and searches over them.
    const raceDays = $derived(
        days.length && raceSegments?.numRows ? buildDayRaceDataset(raceSegments, days) : null
    );
    const noEvents = $derived(
        raceDays ? buildReplay(raceDays.tracks, { numRows: 0, ms: [], kind: [] }) : null
    );

    /* --- wording ----------------------------------------------------------------- */

    function formatDay(date: string): string {
        const parsed = new Date(`${date}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) return date;
        return parsed.toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    }

    let stripsWidth = $state(0);
    let speedWidth = $state(0);
    let sunburstWidth = $state(0);
</script>

<Seo
    title="Google Timeline export, explained point by point — Buho"
    description={DESCRIPTION}
    jsonLd={articleLd}
/>

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Positions guide" title={TITLE}>
        {#snippet lede()}
            <p>
                A Google Timeline export is one JSON file. This guide starts from that file and
                zooms in, down to a single point, then back out to every day.
            </p>
        {/snippet}

        {#if hasData}
            <GuideNote label={noteLabel}>
                {#if daysReady}
                    <strong>{days.length.toLocaleString()}</strong> days, from
                    <strong>{formatDay(dayList[0])}</strong> to
                    <strong>{formatDay(dayList[dayList.length - 1])}</strong>.
                    {#if sample}Invented, but shaped like a real Timeline.{/if}
                {:else}
                    Reading your export…
                {/if}
            </GuideNote>
        {:else}
            <GuideStart module={positions} onSample={loadSample} {sampling} />
        {/if}
    </GuideHero>

    <GuideStep {...step('positions-file')} kicker="Timeline.json">
        <div class="guide-prose">
            <p>Your export is one JSON file that lists entries in time order.</p>
        </div>

        <JsonListing
            lines={fileOutline(
                ready && summary
                    ? {
                          visits: summary.visits,
                          activities: summary.activities,
                          pathPoints: summary.pathPoints,
                      }
                    : null
            )}
            label="The file, folded"
        />
    </GuideStep>

    <GuideStep {...step('positions-kinds')} kicker="visit · activity · timelinePath">
        <div class="guide-prose">
            <p>There are three kinds of entry.</p>
        </div>

        <JsonListing lines={entries} label="Three entries of a Timeline export" />

        <div class="guide-prose">
            <p>
                Visits and activities are Google's guesses about the points. This guide follows the
                points.
            </p>
        </div>
    </GuideStep>

    <GuideStep {...step('positions-point')} kicker="point">
        <div class="guide-prose">
            <p>
                This point says where the phone was at <strong>
                    {shownPoint.at.slice(11, 16)}
                </strong>
                on <strong>{formatDay(shownPoint.at.slice(0, 10))}</strong>.
            </p>
        </div>

        <JsonListing lines={pointLines} label="One point of the file" />

        <GuideFigure
            caption="The same point on the map."
            ready={ready && point !== null}
            {placeholder}
            placeholderHeight={300}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            {#if point}
                <DayPointsMap points={[point]} active={0} />
                <div class="point-actions">
                    <button type="button" onclick={anotherPoint} disabled={drawing}>
                        {drawing ? 'Drawing…' : 'Another point'}
                    </button>
                    <button type="button" onclick={() => point && openDay(point.date)}>
                        Open this day
                    </button>
                </div>
            {/if}
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('positions-day')} kicker="timelinePath">
        <div class="guide-prose">
            <p>All the points of that day, in order. Hover one to see where you were.</p>
        </div>

        <GuideFigure
            caption="Midnight to midnight. The gaps are stays, where Google writes a visit instead of points."
            ready={daysReady && day !== null}
            placeholder={hasData ? 'Building your days…' : placeholder}
            placeholderHeight={460}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            {#if day}
                <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                <DayLine
                    {marks}
                    {selected}
                    label="Every point of {formatDay(day)}"
                    onHover={(id) => (hovered = id)}
                    onSelect={(id) => (selected = id)}
                />
                <div class="day-map">
                    <DayPointsMap points={dayPoints} {active} />
                </div>
            {/if}
        </GuideFigure>

        {#if daysReady && day}
            <GuideNote label={noteLabel}>
                <strong>{dayPoints.length.toLocaleString()}</strong> points that day, and
                <strong>{formatKm(dayKm(dayPoints))}</strong> from the first to the last.
            </GuideNote>
        {/if}

        <div class="guide-prose">
            <p>Between two points, Buho draws a straight line. A day's distance is their sum.</p>
        </div>
    </GuideStep>

    <GuideStep {...step('positions-days')} kicker="date">
        <div class="guide-prose">
            <p>Each column is a day the phone recorded. Darker columns mean more kilometres.</p>
        </div>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it in step 4."
            ready={daysReady}
            placeholder={hasData ? 'Building your days…' : placeholder}
            placeholderHeight={220}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <div bind:clientWidth={stripsWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        yearStripsChart(data.days, {
                            width: Math.max(560, data.width),
                            module: 'positions',
                            legend: 'Km / day',
                            format: formatKm,
                            onPick: openDay,
                            selected: data.selected,
                        })}
                    data={{ days: dailyKm(days), width: stripsWidth, selected: day }}
                    share={{ name: 'kilometres-per-day', title: 'Kilometres per day' }}
                />
            </div>
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('positions-totals')} kicker="every day">
        {#if daysReady}
            <div class="guide-tiles" aria-label="Totals, {noteLabel.toLowerCase()}">
                <div class="guide-tile">
                    <span class="guide-tile-value">{days.length.toLocaleString()}</span>
                    <span class="guide-tile-label">days recorded</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{formatKm(kmTotal)}</span>
                    <span class="guide-tile-label">measured along the points</span>
                </div>
                {#if summary && summary.pathPoints > 0}
                    <div class="guide-tile">
                        <span class="guide-tile-value">{summary.pathPoints.toLocaleString()}</span>
                        <span class="guide-tile-label">points in the file</span>
                    </div>
                {/if}
            </div>
        {:else}
            <GuideFigure
                caption="The days, kilometres and points of the export."
                ready={false}
                {placeholder}
                placeholderHeight={110}
            >
                <div></div>
            </GuideFigure>
        {/if}
    </GuideStep>

    <GuideStep {...step('positions-zones')} kicker="country · region · town">
        <div class="guide-prose">
            <p>
                Time spent in each country, region, department and town, worked out from the
                coordinates.
            </p>
        </div>

        <GuideFigure
            caption="Time spent by country, then region, then town. Click a ring to go down a level, the centre to come back up."
            ready={zonesReady}
            placeholder={geoPending
                ? (dataStore.geo?.message ?? 'Locating your points…')
                : placeholder}
            placeholderHeight={420}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <div class="sunburst" bind:clientWidth={sunburstWidth}>
                {#if sunburstWidth > 0}
                    <SunburstExplorer
                        data={tree}
                        width={sunburstWidth}
                        height={Math.min(560, sunburstWidth)}
                        filters={zoneFilters}
                        keyByDepth={ZONE_KEY_BY_DEPTH}
                        rootLabel="All places"
                        formatValue={formatHours}
                        otherLabels={ZONE_OTHER_LABELS}
                        testId="zone-sunburst"
                    />
                {/if}
            </div>
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('positions-speed')} kicker="speed">
        <div class="guide-prose">
            <p>
                Speed between each pair of points. Walking, cycling and driving form separate peaks.
            </p>
        </div>

        <GuideFigure
            caption="Every moving stretch by its speed, in 1 km/h steps."
            ready={ready && (speed?.totalLegs ?? 0) > 0}
            {placeholder}
            placeholderHeight={320}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <div bind:clientWidth={speedWidth}>
                {#if speed}
                    <SpeedDistributionChart
                        bins={speed.bins}
                        maxKmh={speed.maxKmh}
                        medianKmh={speed.medianKmh}
                        width={Math.max(560, speedWidth)}
                    />
                {/if}
            </div>
        </GuideFigure>

        {#if ready && speed && speed.totalLegs > 0}
            <GuideNote label={noteLabel}>
                Median speed <strong>{Math.round(speed.medianKmh).toLocaleString()} km/h</strong>;
                <strong>{percent(shareBelow(15))}</strong> of the stretches under 15 km/h.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('positions-replay')} kicker="every day, on one clock">
        <div class="guide-prose">
            <p>All your days replayed at once, on a 24-hour clock.</p>
        </div>

        <GuideFigure
            caption="Each dot is one day. Play it or scrub it."
            ready={tracesReady}
            placeholder={hasData ? 'Building your days…' : placeholder}
            placeholderHeight={480}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            {#if raceDays && noEvents}
                <ReplayMap
                    days={raceDays}
                    replay={noEvents}
                    layers={[]}
                    viz="day-race-map"
                    title="Every day at once"
                />
            {/if}
        </GuideFigure>
        <p class="replay-link">
            <a href={resolve('/replay')}>With your messages, music and searches → Replay</a>
        </p>
    </GuideStep>

    <GuideStep {...step('positions-shapes')} kicker="every day, from one point">
        <div class="guide-prose">
            <p>Every day moved to start from the same point, to compare their shapes.</p>
        </div>

        <GuideFigure
            caption="Every day from the same starting point, on the clock of the day."
            ready={tracesReady && hasContinuous}
            placeholder={hasData ? 'Building your days…' : placeholder}
            placeholderHeight={480}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            {#if raceSegments}
                <RelativeTraceRace {days} segments={raceSegments} mode="days" />
            {/if}
        </GuideFigure>

        <GuideFigure
            caption="Every day turned so its farthest point is at the top. After Dominic Royé's The shapes of rivers."
            ready={tracesReady}
            placeholder={hasData ? 'Building your days…' : placeholder}
            placeholderHeight={480}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            {#if raceSegments}
                <TraceShapes {days} segments={raceSegments} />
            {/if}
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/positions/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/positions/others')}>See Others</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .day-map {
        margin-top: 0.75rem;
    }

    .point-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.75rem;
        margin-top: 0.75rem;
    }

    .point-actions button {
        padding: 0.4rem 0.9rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .point-actions button:hover:not(:disabled) {
        border-color: var(--module-accent);
    }

    .point-actions button:disabled {
        cursor: progress;
        opacity: 0.7;
    }

    .sunburst {
        width: 100%;
        display: flex;
        justify-content: center;
    }

    .replay-link {
        margin: 0.75rem 0 0;
        font-size: var(--text-small);
    }

    .replay-link a {
        color: hsl(var(--foreground));
    }
</style>
