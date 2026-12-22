<script lang="ts">
    import { resolve } from '$app/paths';
    import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
    import { LocalFilterStore } from '#lib/stores/localFilters.svelte.ts';
    import { Reading } from '#lib/stores/reading.svelte.ts';

    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideYearStrips from '#lib/components/guide/GuideYearStrips.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import ShowDay from '#lib/components/guide/ShowDay.svelte';
    import ReplayMap from '#lib/components/calendar/ReplayMap.svelte';
    import TreemapExplorer from '#lib/components/visualizations/TreemapExplorer.svelte';
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';
    import RelativeTraceRace from '#lib/components/visualizations/guide/RelativeTraceRace.svelte';
    import SpeedDistributionChart from '#lib/components/visualizations/guide/SpeedDistributionChart.svelte';
    import TraceShapes from '#lib/components/visualizations/guide/TraceShapes.svelte';
    import DayPath from './DayPath.svelte';

    import type { DayRow } from '#lib/data/geo/daysDataset.ts';
    import {
        getDayRaceSegments,
        getDays,
        getSpeedDistribution,
        type DayRaceSegmentRows,
    } from '#lib/data/queries/positionsQueries.ts';
    import {
        getDayPoints,
        getRandomPoint,
        getTimelineSummary,
        getZoneHours,
        type RandomPoint,
        type ZoneHours,
    } from '#lib/data/queries/positionsGuideQueries.ts';
    import { buildReplay } from '#lib/calendar/replay.ts';
    import { busiestDay } from '#lib/guide/days.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { formatDay } from '#lib/utils/dates.ts';
    import { formatKm, percent, plural } from '#lib/utils/format.ts';
    import { topTotal } from '#lib/utils/totals.ts';
    import { buildDayRaceDataset } from '#lib/visualizations/dayRaceData.ts';
    import { daysWithin } from '#lib/visualizations/guidePeriod.ts';
    import {
        EXAMPLE_ENTRIES,
        TOWN_LEVELS,
        dayKm,
        formatHours,
        geoString,
        pointMarks,
        timelineListing,
        zoneTree,
    } from '#lib/visualizations/positionsGuide.ts';
    import { hasContinuousRows } from '#lib/visualizations/relativeTraces.ts';

    /**
     * What a Google Timeline export holds, read the way it is built, in three
     * parts: the file and one point of it, one day of points and the speeds
     * between them, then every day, and what all of them add up to.
     *
     * The summary and the file are Timeline's alone; from one day on, the
     * figures show where you were, every source together, as the positions view
     * does.
     */

    const STEPS = [
        { id: 'positions-kinds', title: 'Three kinds of entry' },
        { id: 'positions-day', title: 'One day of points' },
        { id: 'positions-days', title: 'All the days' },
    ];

    const entries = timelineListing(EXAMPLE_ENTRIES);

    /** The example's second point, as the step about one point shows it before any export. */
    const EXAMPLE_POINT = { lat: 48.862, lon: 2.33, at: '2024-03-01 08:45:00' };

    const guide = new Guide({
        module: 'positions',
        source: 'google-timeline',
        rows: 'positions',
        read: (range) => ({
            summary: getTimelineSummary(range),
            speeds: getSpeedDistribution(range),
        }),
        history: () =>
            records.value.map(({ day, kmTraveled }) => ({ date: day, value: kmTraveled })),
        holds: ({ summary }) => summary.visits + summary.activities + summary.pathPoints > 0,
    });
    const { blank, ready, day, days, period } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const speeds = $derived(guide.figures?.speeds);

    // Built twice, from the raw segments and again with the place names, so the
    // days land well before every point is located.
    const records: Reading<DayRow[]> = new Reading({
        empty: [],
        wanted: () =>
            guide.hasData && geoEnrichment.daysVersion > 0
                ? String(geoEnrichment.daysVersion)
                : null,
        read: getDays,
    });
    const dayRows = $derived(daysWithin(records.value, period.range, (record) => record.day));
    const daysReady = $derived(ready && days.length > 0);
    const noDays = $derived(
        geoEnrichment.failed ? 'Your days couldn’t be built.' : 'Building your days…'
    );

    /* --- one point ------------------------------------------------------------ */

    const point = guide.alongside<RandomPoint | null>(null, () => 'point', getRandomPoint);

    let drawing = $state(false);
    async function anotherPoint() {
        drawing = true;
        try {
            point.value = await getRandomPoint(period.range);
        } finally {
            drawing = false;
        }
    }

    const shownPoint = $derived(point.value ?? EXAMPLE_POINT);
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

    /* --- one day, and the speeds ------------------------------------------------ */

    const points = guide.ofDay(getDayPoints);
    const dayPoints = $derived(points.value);

    /** Share of the moving stretches slower than this many km/h. */
    function shareBelow(kmh: number): number {
        if (!speeds || speeds.totalLegs === 0) return 0;
        return speeds.bins.slice(0, kmh).reduce((sum, count) => sum + count, 0) / speeds.totalLegs;
    }

    /* --- every day, and what they add up to ------------------------------------- */

    const farthest = $derived(busiestDay(days));
    const kmTotal = $derived(days.reduce((sum, { value }) => sum + value, 0));

    // The places are named last, so they wait for the whole attribution.
    const located = guide.alongside<ZoneHours[]>(
        [],
        () => (geoEnrichment.version > 0 ? String(geoEnrichment.version) : null),
        getZoneHours
    );
    const zones = $derived(located.value);
    const zoneFilters = new LocalFilterStore();
    const tree = $derived(zoneTree(zones));
    const countries = $derived(new Set(zones.map((zone) => zone.country)).size);
    const town = $derived(
        topTotal(
            zones,
            (zone) => zone.nearestCity,
            (zone) => zone.hours
        )
    );
    let treemapWidth = $state(0);

    // Every day at once: the replay's map with the days alone. The replay
    // itself plays the messages, music and searches over them.
    const traces = new Reading<DayRaceSegmentRows | null>({
        empty: null,
        wanted: () => (guide.hasData ? 'all' : null),
        read: getDayRaceSegments,
    });
    const segments = $derived(traces.value);
    const tracesReady = $derived(days.length > 0 && segments !== null && segments.numRows > 0);
    const raceDays = $derived(
        tracesReady && segments ? buildDayRaceDataset(segments, dayRows) : null
    );
    const noEvents = $derived(
        raceDays && buildReplay(raceDays.tracks, { numRows: 0, ms: [], kind: [] })
    );
</script>

<GuideShell
    {guide}
    steps={STEPS}
    unit={{ one: 'along the points', many: 'along the points' }}
    format={formatKm}
    sample="an invented Timeline"
>
    {#snippet lede()}
        Your Google Timeline lists where your phone was, point after point, day after day: the
        places you stayed, the trips between them, the paths they followed.
    {/snippet}

    <GuideStep id="positions-kinds">
        <div class="guide-prose">
            <p>
                Since 2024, Timeline is kept on the phone rather than in your Google account: the
                export is one file from the phone, its entries in time order. There are three kinds{#if blank || ready}:
                    <GuideValue value={() => summary!.visits.toLocaleString()} />
                    {plural(summary?.visits, 'visit')},
                    <GuideValue value={() => summary!.activities.toLocaleString()} />
                    {plural(summary?.activities, 'activity', 'activities')} and
                    <GuideValue value={() => summary!.pathPoints.toLocaleString()} />
                    {plural(summary?.pathPoints, 'point')} here{/if}.
            </p>
        </div>

        <JsonListing lines={entries} label="Three entries of a Timeline export" />

        <div class="guide-prose">
            <p>
                Visits and activities are Google’s guesses about the points: a stay at a place it
                names, a trip it calls walking or driving. The points are what the phone measured,
                and this guide follows them. A point is a latitude and a longitude, with a time:
                this one is from
                {#if point.value}<GuideValue value={shownPoint.at.slice(11, 16)} />{:else}<strong>
                        {shownPoint.at.slice(11, 16)}
                    </strong>{/if} on
                {#if point.value}<GuideValue value={formatDay(shownPoint.at)} />, drawn at random
                    from the export{:else}<strong>
                        {formatDay(shownPoint.at)}
                    </strong>{/if}.
            </p>
        </div>

        <JsonListing lines={pointLines} label="One point of the file" />

        <GuideFigure
            caption="The same point on the map."
            ready={point.value !== null}
            placeholderHeight={300}
            bare
        >
            {#if point.value}
                {@const { date } = point.value}
                <DayPointsMap points={[point.value]} active={0} />
                <div class="point-actions">
                    <button type="button" onclick={anotherPoint} disabled={drawing}>
                        {drawing ? 'Drawing…' : 'Another point'}
                    </button>
                    <button type="button" onclick={() => guide.openDay(date)}>
                        Open this day
                    </button>
                </div>
            {/if}
        </GuideFigure>
    </GuideStep>

    <GuideStep id="positions-day">
        <div class="guide-prose">
            <p>
                Joined by straight lines, a day’s points are its path, and the lines add up to its
                distance{#if blank || (daysReady && day && dayPoints.length > 0)}:
                    <GuideValue value={() => dayPoints.length.toLocaleString()} />
                    {plural(dayPoints.length, 'point')} and
                    <GuideValue value={() => formatKm(dayKm(dayPoints))} /> on the day shown{/if}.
                Where you stayed put, the line has a gap: Google writes a visit there instead of
                points.
            </p>
        </div>

        <GuideFigure
            caption="Midnight to midnight. Hover a point to see where you were."
            ready={daysReady}
            empty={noDays}
            placeholderHeight={460}
            bare
        >
            <DayPath points={dayPoints} marks={pointMarks(dayPoints)} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Each line between two points is a stretch, and its length over its time is a speed.
                Over {period.label}, walking, cycling and driving make separate peaks{#if blank || (ready && speeds!.totalLegs > 0)}:
                    half of the stretches here are under
                    <GuideValue
                        value={() => `${Math.round(speeds!.medianKmh).toLocaleString()} km/h`}
                    />, and <GuideValue value={() => percent(shareBelow(15))} /> under 15 km/h{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every moving stretch by its speed, in 1 km/h steps."
            ready={(speeds?.totalLegs ?? 0) > 0}
            empty="No stretch here has a speed."
            placeholderHeight={320}
        >
            {#if speeds}
                <SpeedDistributionChart {speeds} />
            {/if}
        </GuideFigure>
    </GuideStep>

    <GuideStep id="positions-days">
        <div class="guide-prose">
            <p>
                From the coordinates alone, every hour can be placed in a country, a region and a
                town{#if blank || town}:
                    <GuideValue value={() => countries.toLocaleString()} />
                    {plural(countries, 'country', 'countries')} here, and the most time in
                    <GuideValue value={() => town!.name} />,
                    <GuideValue value={() => formatHours(town!.value)} />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Time spent by country, then region, then town. Click a tile to go down a level, the path above it to come back up."
            ready={zones.length > 0}
            empty={geoEnrichment.state?.message ?? 'Locating your points…'}
            placeholderHeight={420}
        >
            <div class="treemap" bind:clientWidth={treemapWidth}>
                {#if treemapWidth > 0}
                    <TreemapExplorer
                        data={tree}
                        width={treemapWidth}
                        height={Math.min(520, Math.round(treemapWidth * 0.8))}
                        filters={zoneFilters}
                        levels={TOWN_LEVELS}
                        rootLabel="All places"
                        formatValue={formatHours}
                    />
                {/if}
            </div>
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A day’s distance is the sum of its stretches{#if blank || daysReady}:
                    <GuideValue value={() => formatKm(kmTotal)} /> over
                    <GuideValue value={() => days.length.toLocaleString()} />
                    {plural(days.length, 'day')} here{/if}.
                {#if blank || (daysReady && farthest)}
                    The farthest,
                    <GuideValue value={() => formatDay(farthest!.date)} />, has
                    <GuideValue value={() => formatKm(farthest!.value)} />.
                    {#if daysReady && farthest}
                        <ShowDay date={farthest.date} />
                    {/if}
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={daysReady}
            empty={noDays}
            placeholderHeight={220}
        >
            <GuideYearStrips
                legend="Km / day"
                format={formatKm}
                share={{ name: 'kilometres-per-day', title: 'Kilometres per day' }}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The days can also be put on top of each other rather than side by side. On one
                24-hour clock, each dot is one day, at the place you were at that hour of it{#if blank || tracesReady}:
                    play it, and
                    <GuideValue value={() => days.length.toLocaleString()} />
                    {plural(days.length, 'day moves', 'days move')} at once{/if}.
            </p>
        </div>

        <GuideFigure
            caption="All the days on one 24-hour clock, each dot one day. Play it or scrub it."
            ready={tracesReady}
            empty={noDays}
            placeholderHeight={480}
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

        <div class="guide-prose">
            <p>
                Moved so that every day starts from the same point, the days can be compared by
                their shape alone. The first figure plays them on the clock of the day; the second
                turns each so its farthest point is at the top, after Dominic Royé’s
                <em>The shapes of rivers</em>. Days that went the same way fall on the same line.
            </p>
        </div>

        <GuideFigure
            caption="Every day from the same starting point, on the clock of the day."
            ready={tracesReady && hasContinuousRows(segments!)}
            empty={tracesReady ? 'No day here was recorded from end to end.' : noDays}
            placeholderHeight={480}
            bare
        >
            {#if segments}
                <RelativeTraceRace days={dayRows} {segments} mode="days" />
            {/if}
        </GuideFigure>

        <GuideFigure
            caption="Every day turned so its farthest point is at the top."
            ready={tracesReady}
            empty={noDays}
            placeholderHeight={480}
            bare
        >
            {#if segments}
                <TraceShapes days={dayRows} {segments} />
            {/if}
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/positions/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/positions/others')}>More charts</a>
        </div>
    </GuideStep>
</GuideShell>

<style>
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

    .treemap {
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
