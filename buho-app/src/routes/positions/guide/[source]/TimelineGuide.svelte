<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { LocalFilterStore } from '#lib/stores/localFilters.svelte.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuidePeriodPicker from '#lib/components/guide/GuidePeriodPicker.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideSourcePicker, {
        type SourceOption,
    } from '#lib/components/guide/GuideSourcePicker.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';
    import TreemapExplorer from '#lib/components/visualizations/TreemapExplorer.svelte';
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
        getSegmentsBySource,
        getTimelineSummary,
        getZoneHours,
        type DayPoint,
        type RandomPoint,
        type TimelineSummary,
        type ZoneHours,
    } from '#lib/data/queries/positionsGuideQueries.ts';
    import { daysWithin } from '#lib/visualizations/guidePeriod.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import { hasContinuousRows } from '#lib/visualizations/relativeTraces.ts';
    import { buildDayRaceDataset } from '#lib/visualizations/dayRaceData.ts';
    import { buildReplay } from '#lib/calendar/replay.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import {
        EXAMPLE_ENTRIES,
        POSITIONS_SOURCES,
        ZONE_KEY_BY_DEPTH,
        ZONE_OTHER_LABELS,
        dailyKm,
        dayKm,
        focusDay,
        formatHours,
        formatKm,
        geoString,
        pointMarks,
        timelineListing,
        zoneTree,
    } from '#lib/visualizations/positionsGuide.ts';

    /**
     * What a Google Timeline export holds, read the way it is built, in three
     * parts: the file and one point of it, one day of points and the speeds
     * between them, then every day, and what all of them add up to.
     *
     * Every sentence holds for any Timeline and is rendered on the server for
     * whoever arrives from a search. The reader's own figures go inside those
     * sentences once an export is loaded, in `.guide-value`.
     *
     * One guide of several, one per source: the recorded tracks of a watch,
     * Strava or Arc have theirs (`TracksGuide`). The summary and the file are
     * Timeline's alone; from one day on, the figures show where you were,
     * every source together, as the positions view does.
     */

    const STEPS = [
        { id: 'positions-kinds', title: 'Three kinds of entry' },
        { id: 'positions-day', title: 'One day of points' },
        { id: 'positions-days', title: 'All the days' },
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
        url: `${SITE_URL}/positions/guide/google-timeline`,
        about: { '@type': 'Thing', name: 'Google Maps Timeline export' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    const entries = timelineListing(EXAMPLE_ENTRIES);

    /** The example's second point, as the step about one point shows it before any export. */
    const EXAMPLE_POINT = { lat: 48.862, lon: 2.33, at: '2024-03-01 08:45:00' };

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.positions && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('positions'));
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

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<TimelineSummary | null>(null);
    let speed = $state<SpeedDistribution | null>(null);
    let raceSegments = $state.raw<DayRaceSegmentRows | null>(null);
    let point = $state<RandomPoint | null>(null);
    /** Every day there is; `days` are the ones in the window. */
    let history = $state.raw<DayRecord[]>([]);
    const amounts = $derived(
        history.map((record) => ({ date: record.day, value: record.kmTraveled }))
    );
    const days = $derived(daysWithin(history, period.range, (record) => record.day));
    let zones = $state.raw<ZoneHours[]>([]);
    let counts = $state<Array<{ source: string; rows: number }>>([]);

    // What reads the segments directly is ready as soon as the import unblocks.
    // Dropped when the segments go, read again when they are back.
    let readFor: string | null = null;
    $effect(() => {
        const { key, range } = period;
        if (!hasData) {
            readFor = null;
            loaded = false;
            period.clear();
            return;
        }
        if (readFor === key) return;
        readFor = key;
        (async () => {
            const read = await Promise.all([
                getTimelineSummary(range),
                getSpeedDistribution(range),
                getDayRaceSegments(),
                getRandomPoint(range),
                getSegmentsBySource(),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [summary, speed, raceSegments, point, counts] = read;
            loaded = true;
        })();
    });

    // The daily dataset is built twice, from the raw segments and again with
    // the place names, so it lands well before attribution completes.
    let daysFor = 0;
    $effect(() => {
        const version = dataStore.daysVersion;
        if (!hasData) {
            daysFor = 0;
            history = [];
            return;
        }
        if (version === 0 || version === daysFor) return;
        daysFor = version;
        getDays().then((rows) => {
            if (daysFor === version) history = rows;
        });
    });

    // The zones need the attributed columns, so they wait for the whole enrichment.
    let zonesFor: string | null = null;
    $effect(() => {
        const version = dataStore.geoVersion;
        const { key, range } = period;
        if (!hasData) {
            zonesFor = null;
            zones = [];
            return;
        }
        const wanted = `${version}|${key}`;
        if (version === 0 || wanted === zonesFor) return;
        zonesFor = wanted;
        getZoneHours(range).then((rows) => {
            if (zonesFor === wanted) zones = rows;
        });
    });

    /** Rows of Timeline's own: the guide draws nothing from the other sources alone. */
    const timelineRows = $derived(
        summary ? summary.visits + summary.activities + summary.pathPoints : 0
    );
    const ready = $derived(hasData && loaded && timelineRows > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData);
    /** Positions are loaded, but none from Google Timeline. */
    const otherSources = $derived(
        hasData &&
            loaded &&
            timelineRows === 0 &&
            !counts.some((entry) => entry.source === 'google-timeline')
    );
    const daysReady = $derived(ready && days.length > 0);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : otherSources
              ? 'Drawn once a Timeline is loaded: the positions here come from another source.'
              : loaded && !ready
                ? 'Nothing in the period picked above.'
                : 'Reading your export…'
    );

    /** One guide per source, each with its rows that are loaded. */
    const pickerOptions = $derived<SourceOption[]>(
        POSITIONS_SOURCES.map((option) => ({
            id: option.id,
            label: option.label,
            href: resolve('/positions/guide/[source]', { source: option.id }),
            count: hasData ? (counts.find((entry) => entry.source === option.id)?.rows ?? 0) : 0,
        }))
    );
    /** The other sources whose rows are loaded. */
    const elsewhere = $derived(
        pickerOptions.filter((option) => option.id !== 'google-timeline' && (option.count ?? 0) > 0)
    );

    /* --- one point ------------------------------------------------------------ */

    let drawing = $state(false);
    async function anotherPoint() {
        drawing = true;
        try {
            point = await getRandomPoint(period.range);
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
        const current = daysReady ? day : null;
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
    const zonesReady = $derived(ready && zones.length > 0);

    /** Share of the moving stretches slower than this many km/h. */
    function shareBelow(kmh: number): number {
        if (!speed || speed.totalLegs === 0) return 0;
        return speed.bins.slice(0, kmh).reduce((sum, count) => sum + count, 0) / speed.totalLegs;
    }

    /** Countries counted, and the town with the most hours, once the zones are in. */
    const countries = $derived(new Set(zones.map((zone) => zone.country)).size);
    const topCity = $derived.by(() => {
        const hours = new Map<string, number>();
        for (const zone of zones) {
            if (zone.city) hours.set(zone.city, (hours.get(zone.city) ?? 0) + zone.hours);
        }
        let best: { name: string; hours: number } | null = null;
        for (const [name, value] of hours) {
            if (!best || value > best.hours) best = { name, hours: value };
        }
        return best;
    });

    /** Days from the first recorded day to the last, both counted. */
    const spanDays = $derived(
        dayList.length > 0
            ? Math.round(
                  (Date.parse(dayList[dayList.length - 1]) - Date.parse(dayList[0])) / 86_400_000
              ) + 1
            : 0
    );
    const emptyDays = $derived(Math.max(0, spanDays - days.length));
    const noun = (count: number, one: string, many: string) => (count === 1 ? one : many);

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

{#snippet sourcePicker()}
    <GuideSourcePicker options={pickerOptions} current="google-timeline" label="Guides by source" />
{/snippet}

<GuideArticle contents={STEPS}>
    <GuideHero
        kicker="Positions guide"
        source="google-timeline"
        picker={sourcePicker}
        title={TITLE}
    >
        {#snippet lede()}
            <p>
                Your Google Timeline lists where your phone was, point after point, day after day:
                the places you stayed, the trips between them, the paths they followed.
                {#if otherSources}
                    None of the positions loaded comes from Google Timeline, so the figures here
                    stay empty{#if elsewhere.length > 0}: yours are in the guide for {#each elsewhere as other, index (other.id)}{index ===
                            0
                                ? ''
                                : ' and '}<a href={other.href}>{other.label}</a>{/each}{/if}.
                {/if}
                Let's explore what's in it.
            </p>
        {/snippet}
        {#if !otherSources}
            <GuidePeriodPicker
                {period}
                days={amounts}
                unit={{ one: 'along the points', many: 'along the points' }}
                format={formatKm}
                sample={sample ? 'an invented Timeline' : undefined}
                trackId="timeline-guide"
            />
        {/if}
    </GuideHero>

    <GuideStep {...step('positions-kinds')}>
        <div class="guide-prose">
            <p>
                Since 2024, Timeline is kept on the phone rather than in your Google account: the
                export is one file from the phone, its entries in time order. There are three kinds{#if blank || (ready && summary)}:
                    <GuideValue value={blank ? null : summary!.visits.toLocaleString()} />
                    {noun(blank ? 2 : summary!.visits, 'visit', 'visits')},
                    <GuideValue value={blank ? null : summary!.activities.toLocaleString()} />
                    {noun(blank ? 2 : summary!.activities, 'activity', 'activities')} and
                    <GuideValue value={blank ? null : summary!.pathPoints.toLocaleString()} />
                    {noun(blank ? 2 : summary!.pathPoints, 'point', 'points')} here{/if}.
            </p>
        </div>

        <JsonListing lines={entries} label="Three entries of a Timeline export" />

        <div class="guide-prose">
            <p>
                Visits and activities are Google’s guesses about the points: a stay at a place it
                names, a trip it calls walking or driving. The points are what the phone measured,
                and this guide follows them. A point is a latitude and a longitude, with a time:
                this one is from
                {#if ready && point}<GuideValue
                        value={blank ? null : shownPoint.at.slice(11, 16)}
                    />{:else}<strong>{shownPoint.at.slice(11, 16)}</strong>{/if} on
                {#if ready && point}<GuideValue
                        value={blank ? null : formatDay(shownPoint.at.slice(0, 10))}
                    />, drawn at random from the export{:else}<strong>
                        {formatDay(shownPoint.at.slice(0, 10))}
                    </strong>{/if}.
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

    <GuideStep {...step('positions-day')}>
        <div class="guide-prose">
            <p>
                Joined by straight lines, a day’s points are its path, and the lines add up to its
                distance{#if blank || (daysReady && day && dayPoints.length > 0)}:
                    <GuideValue value={blank ? null : dayPoints.length.toLocaleString()} />
                    {noun(blank ? 2 : dayPoints.length, 'point', 'points')} and
                    <GuideValue value={blank ? null : formatKm(dayKm(dayPoints))} /> on the day shown{/if}.
                Where you stayed put, the line has a gap: Google writes a visit there instead of
                points.
            </p>
        </div>

        <GuideFigure
            caption="Midnight to midnight. Hover a point to see where you were."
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

        <div class="guide-prose">
            <p>
                Each line between two points is a stretch, and its length over its time is a speed.
                Over {period.label}, walking, cycling and driving make separate peaks{#if blank || (ready && speed && speed!.totalLegs > 0)}:
                    half of the stretches here are under
                    <GuideValue
                        value={blank
                            ? null
                            : `${Math.round(speed!.medianKmh).toLocaleString()} km/h`}
                    />, and <GuideValue value={blank ? null : percent(shareBelow(15))} /> under 15 km/h{/if}.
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
    </GuideStep>

    <GuideStep {...step('positions-days')}>
        <div class="guide-prose">
            <p>
                From the coordinates alone, every hour can be placed in a country, a region and a
                town{#if blank || (zonesReady && topCity)}:
                    <GuideValue value={blank ? null : countries.toLocaleString()} />
                    {noun(blank ? 2 : countries, 'country', 'countries')} here, and the most time in
                    <GuideValue value={blank ? null : topCity!.name} />,
                    <GuideValue value={blank ? null : formatHours(topCity!.hours)} />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Time spent by country, then region, then town. Click a tile to go down a level, the path above it to come back up."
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
                    <TreemapExplorer
                        data={tree}
                        width={sunburstWidth}
                        height={Math.min(520, Math.round(sunburstWidth * 0.8))}
                        filters={zoneFilters}
                        keyByDepth={ZONE_KEY_BY_DEPTH}
                        rootLabel="All places"
                        formatValue={formatHours}
                        otherLabels={ZONE_OTHER_LABELS}
                        testId="zone-treemap"
                    />
                {/if}
            </div>
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A day’s distance is the sum of its stretches{#if blank || daysReady}:
                    <GuideValue value={blank ? null : formatKm(kmTotal)} /> over
                    <GuideValue value={blank ? null : days.length.toLocaleString()} />
                    {noun(blank ? 2 : days.length, 'day', 'days')} here{/if}.
                {#if blank || (daysReady && emptyDays > 0)}
                    Of the <GuideValue value={blank ? null : spanDays.toLocaleString()} /> days from the
                    first to the last,
                    <GuideValue value={blank ? null : emptyDays.toLocaleString()} />
                    {noun(blank ? 2 : emptyDays, 'has', 'have')} no point at all.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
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

        <div class="guide-prose">
            <p>
                The days can also be put on top of each other rather than side by side. On one
                24-hour clock, each dot is one day, at the place you were at that hour of it{#if blank || tracesReady}:
                    play it, and
                    <GuideValue value={blank ? null : days.length.toLocaleString()} />
                    {noun(blank ? 2 : days.length, 'day moves', 'days move')} at once{/if}.
            </p>
        </div>

        <GuideFigure
            caption="All the days on one 24-hour clock, each dot one day. Play it or scrub it."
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
            caption="Every day turned so its farthest point is at the top."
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
