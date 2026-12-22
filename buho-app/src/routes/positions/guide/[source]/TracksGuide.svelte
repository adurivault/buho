<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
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
    import DayCurves from '#lib/components/guide/DayCurves.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';
    import SpeedDistributionChart from '#lib/components/visualizations/guide/SpeedDistributionChart.svelte';

    import {
        getOutings,
        getSegmentsBySource,
        getTrackDayPoints,
        getTrackDays,
        getTrackSpeeds,
        getTrackSummary,
        OUTING_GAP_MINUTES,
        type Outing,
        type TrackPoint,
        type TrackSource,
        type TrackSummary,
    } from '#lib/data/queries/positionsGuideQueries.ts';
    import type { SpeedDistribution } from '#lib/data/queries/positionsQueries.ts';
    import { sourceOf } from '#lib/guideSources.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import {
        POSITIONS_SOURCES,
        arcItemListing,
        dayKm,
        formatDuration,
        formatKm,
        garminRecordListing,
        gpxListing,
        longestOuting,
        sportLabel,
        sportRows,
        trackCurves,
        trackDailyKm,
        trackFocusDay,
        trackMarks,
    } from '#lib/visualizations/positionsGuide.ts';

    /**
     * What a recorder of tracks writes: a Garmin watch's activity files, a
     * Strava archive, or Arc Timeline's log of a life. Three parts: the file
     * and one point of it, one day of points, then every outing or trip, by
     * what it was, how fast it went, and the days it filled.
     *
     * Every sentence holds for any export and is rendered on the server for
     * whoever arrives from a search. The reader's own figures go inside those
     * sentences once an export is loaded, in `.guide-value`, never in a
     * sentence of their own. Each guide reads its own source's rows only, as
     * the file holds them: where two recorders overlap, the Explorer counts a
     * minute once, but a guide describes its own export whole.
     */
    interface Props {
        source: TrackSource;
    }

    let { source }: Props = $props();

    const about = $derived(sourceOf(POSITIONS_SOURCES, source));
    /** Arc logs a life, visits and trips; Garmin and Strava record outings. */
    const arc = $derived(source === 'arc');

    const STEPS = $derived(
        (arc
            ? [
                  { id: 'positions-file', title: 'Visits and trips' },
                  { id: 'positions-day', title: 'One day' },
                  { id: 'positions-days', title: 'Every trip' },
              ]
            : [
                  { id: 'positions-file', title: 'One file per activity' },
                  { id: 'positions-day', title: 'One day of outings' },
                  { id: 'positions-days', title: 'Every outing' },
              ]
        ).map((step, index) => ({ ...step, number: index + 1 }))
    );

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const articleLd = $derived({
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: about.title,
        description: about.description,
        url: `${SITE_URL}/positions/guide/${source}`,
        about: { '@type': 'Thing', name: about.about },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    });

    const listing = $derived(
        source === 'arc'
            ? arcItemListing()
            : source === 'strava'
              ? gpxListing()
              : garminRecordListing()
    );

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.positions && !dataStore.isLoading);

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<TrackSummary | null>(null);
    let outings = $state.raw<Outing[]>([]);
    /** Every day of the export; `days` are the ones in the window. */
    let history = $state.raw<Array<{ date: string; km: number; points: number }>>([]);
    const amounts = $derived(history.map((day) => ({ date: day.date, value: day.km })));
    const days = $derived(period.within(history));
    let speeds = $state<SpeedDistribution | null>(null);
    let counts = $state<Array<{ source: string; rows: number }>>([]);

    // One pass over a table the import has already finished building. Dropped
    // when the positions go and read again when they are back.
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
                getTrackSummary(source, range),
                getOutings(source, range),
                getTrackDays(source),
                getTrackSpeeds(source, range),
                getSegmentsBySource(),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [summary, outings, history, speeds, counts] = read;
            loaded = true;
        })();
    });

    /** Rows of this source's own. */
    const rows = $derived(summary ? summary.points + summary.visits : 0);
    const ready = $derived(hasData && loaded && rows > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData || !loaded);
    /** Positions are loaded, but none from this source. */
    const otherSources = $derived(hasData && loaded && history.length === 0);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : otherSources
              ? `Drawn once ${about.label} positions are loaded: the ones here come from another source.`
              : loaded && !ready
                ? 'Nothing in the period picked above.'
                : 'Reading your export…'
    );
    const noun = (count: number, one: string, many: string) => (count === 1 ? one : many);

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
        pickerOptions.filter((option) => option.id !== source && (option.count ?? 0) > 0)
    );

    /* --- one day --------------------------------------------------------------- */

    const dayList = $derived(days.map((entry) => entry.date));
    let picked = $state<string | null>(null);
    /** The day on screen: the one picked, or a full but ordinary one. */
    const day = $derived(picked && dayList.includes(picked) ? picked : trackFocusDay(days));

    function openDay(date: string) {
        picked = date;
        document.getElementById('positions-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayPoints = $state.raw<TrackPoint[]>([]);
    let pointsFor: string | null = null;
    let hovered = $state<string | null>(null);
    let selected = $state<string | null>(null);
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            pointsFor = null;
            dayPoints = [];
            return;
        }
        if (current === pointsFor) return;
        pointsFor = current;
        hovered = null;
        selected = null;
        getTrackDayPoints(source, current).then((rows) => {
            if (pointsFor === current) dayPoints = rows;
        });
    });

    const marks = $derived(trackMarks(dayPoints));
    const curves = $derived(trackCurves(dayPoints));
    const active = $derived.by(() => {
        const id = hovered ?? selected;
        return id === null ? null : Number(id);
    });

    /* --- what it all adds up to ------------------------------------------------------ */

    const longest = $derived(longestOuting(outings));
    const kinds = $derived(sportRows(outings));
    const heartShare = $derived(
        summary && summary.points > 0 ? summary.withHeart / summary.points : 0
    );

    /** Days from the first to the last, both counted. */
    const spanDays = $derived(
        dayList.length > 0
            ? Math.round(
                  (Date.parse(dayList[dayList.length - 1]) - Date.parse(dayList[0])) / 86_400_000
              ) + 1
            : 0
    );
    const emptyDays = $derived(Math.max(0, spanDays - dayList.length));
    /** The day with the most ground covered. */
    const farthest = $derived(
        days.reduce<(typeof days)[number] | null>(
            (best, entry) => (!best || entry.km > best.km ? entry : best),
            null
        )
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
</script>

<Seo title={about.seoTitle} description={about.description} jsonLd={articleLd} />

{#snippet sourcePicker()}
    <GuideSourcePicker options={pickerOptions} current={source} label="Guides by source" />
{/snippet}

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Positions guide" {source} picker={sourcePicker} title={about.title}>
        {#snippet lede()}
            <p>
                {#if source === 'garmin'}
                    A Garmin watch records where you are while an activity runs, a run, a ride, a
                    hike: a point every second or two, with your heart rate beside it.
                {:else if source === 'strava'}
                    Strava keeps every activity you recorded or uploaded, as the file it came in: a
                    point every few seconds, each with its time.
                {:else}
                    Arc Timeline, an iPhone app, records where you go all day: the places you stay
                    and the trips between them, with a location every few seconds.
                {/if}
                {#if otherSources}
                    None of the positions loaded comes from {about.label}, so the figures here stay
                    empty{#if elsewhere.length > 0}: yours are in the guide for {#each elsewhere as other, index (other.id)}{index ===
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
                unit={{ one: arc ? 'of trips' : 'of tracks', many: arc ? 'of trips' : 'of tracks' }}
                format={formatKm}
                trackId="tracks-guide"
            />
        {/if}
    </GuideHero>

    <GuideStep {...step('positions-file')}>
        <div class="guide-prose">
            <p>
                {#if source === 'garmin'}
                    Each activity is a binary <code>.fit</code> file, among the export’s ten
                    thousand or so: most are the all-day files the steps and health pages read.
                    Decoded, an activity is a list of records{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.points.toLocaleString()} /> points
                        here{/if}. One of them looks like this:
                {:else if source === 'strava'}
                    The archive has every activity in its folder <code>activities/</code>, in the
                    format it was uploaded in: GPX from a phone, FIT from a watch, TCX from older
                    apps, most of them gzipped. A point of a GPX file looks like this{#if blank || ready},
                        and there are <GuideValue
                            value={blank ? null : summary!.points.toLocaleString()}
                        />
                        here{/if}:
                {:else}
                    Arc exports one JSON file per month, or per day, with a list of timeline items,
                    each a visit or a trip{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.visits.toLocaleString()} />
                        {noun(blank ? 2 : summary!.visits, 'visit', 'visits')} here, and
                        <GuideValue value={blank ? null : formatKm(summary!.km)} /> of trips{/if}. A
                    trip has every sample the phone took on the way:
                {/if}
            </p>
        </div>

        <JsonListing
            lines={listing}
            label={source === 'arc'
                ? 'A trip of an Arc export'
                : source === 'strava'
                  ? 'A point of a GPX file'
                  : 'A record of an activity file, decoded'}
        />

        <div class="guide-prose">
            {#if arc}
                <p>
                    Each sample also has its own time zone and the phone’s motion, steps a second
                    and acceleration. Here a trip is thinned to a point every 30 seconds or every
                    200 metres, without the ones the phone was unsure of by more than 100 metres{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.points.toLocaleString()} /> points{/if}.
                </p>
            {:else}
                <p>
                    {#if source === 'garmin'}
                        The units are FIT’s own: positions in semicircles, 2³¹ of them to 180°, and
                        time in seconds since the last day of 1989.
                    {:else}
                        A watch that also syncs to Garmin Connect puts the same activities in both
                        exports.
                    {/if}
                    Only the points are kept here, not the activities they came from, so the outings are
                    found again by cutting wherever {OUTING_GAP_MINUTES} minutes pass without a point,
                    or the sport changes{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.outings.toLocaleString()} />
                        {noun(
                            blank ? 2 : summary!.outings,
                            'outing',
                            'outings'
                        )}{#if blank || summary!.withHeart > 0}, and <GuideValue
                                value={blank ? null : percent(heartShare)}
                            /> of the points have a heart rate{/if}{/if}.
                </p>
            {/if}
        </div>
    </GuideStep>

    <GuideStep {...step('positions-day')}>
        <div class="guide-prose">
            <p>
                Joined up, a day’s points are the path you took{#if blank || (ready && day && dayPoints.length > 0)}:
                    <GuideValue value={blank ? null : dayPoints.length.toLocaleString()} />
                    {noun(blank ? 2 : dayPoints.length, 'point', 'points')} and
                    <GuideValue value={blank ? null : formatKm(dayKm(dayPoints))} /> on the day shown{/if}.
                {#if arc}
                    On the line, the long marks are visits, from arrival to departure, and the ticks
                    are the samples of the trips between them.
                {:else}
                    On the line, each tick is a point; the gaps are the hours between outings.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="Midnight to midnight. Hover a mark to find it on the map."
            ready={ready && day !== null}
            {placeholder}
            placeholderHeight={460}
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

        {#if !arc}
            <div class="guide-prose">
                <p>
                    Each point also has what the watch or the phone measured there: its speed, and
                    the heart rate and altitude where a sensor gave them. Against the clock, the
                    same day:
                </p>
            </div>

            <GuideFigure
                caption="Speed, heart rate and altitude, on the clock of the day picked above."
                ready={ready && day !== null && curves.length > 0}
                placeholder={ready && day !== null
                    ? 'This day has no speed, heart rate or altitude to draw.'
                    : placeholder}
                placeholderHeight={240}
                bare
            >
                {#if day}
                    <DayCurves
                        {curves}
                        label="Speed, heart rate and altitude on {formatDay(day)}"
                    />
                {/if}
            </GuideFigure>
        {/if}
    </GuideStep>

    <GuideStep {...step('positions-days')}>
        <div class="guide-prose">
            <p>
                {#if arc}
                    Arc names the activity of every trip, from walking to the train{#if blank || (ready && kinds.length > 0)}:
                        here, mostly <GuideValue
                            value={blank ? null : kinds[0].label.toLowerCase()}
                        />, <GuideValue value={blank ? null : kinds[0].figure} />{/if}.
                {:else}
                    Each activity names its sport{#if blank || (ready && kinds.length > 0)}:
                        <GuideValue value={blank ? null : kinds.length.toLocaleString()} />
                        {noun(blank ? 2 : kinds.length, 'sport', 'sports')} here, the most ground covered
                        <GuideValue value={blank ? null : kinds[0].label.toLowerCase()} />,
                        <GuideValue value={blank ? null : kinds[0].figure} />{/if}.
                    {#if blank || (ready && longest)}
                        The longest outing is
                        <GuideValue value={blank ? null : formatKm(longest!.km)} /> of
                        <GuideValue
                            value={blank ? null : sportLabel(longest!.sport).toLowerCase()}
                        />, on
                        <GuideValue value={blank ? null : formatDay(longest!.date)} />, in
                        <GuideValue value={blank ? null : formatDuration(longest!.seconds)} />.
                        {#if ready && longest}
                            <button
                                type="button"
                                class="show-day"
                                onclick={() => longest && openDay(longest.date)}
                            >
                                Show that day
                            </button>
                        {/if}
                    {/if}
                {/if}
            </p>
        </div>

        <GuideFigure
            caption={arc ? 'Trips by activity, in kilometres.' : 'Outings by sport, in kilometres.'}
            ready={ready && kinds.length > 0}
            {placeholder}
            placeholderHeight={260}
        >
            <RankedBars rows={kinds} label={arc ? 'Trips by activity' : 'Outings by sport'} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Between two points, the distance and the time give a speed, and each {arc
                    ? 'activity'
                    : 'sport'} has its own range: {arc
                    ? 'walking, cycling and driving make separate peaks'
                    : 'running, cycling and walking make separate peaks'}{#if blank || (ready && speeds && speeds!.totalLegs > 0)}.
                    Half of the points here are under
                    <GuideValue
                        value={blank
                            ? null
                            : `${Math.round(speeds!.medianKmh).toLocaleString()} km/h`}
                    />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every point by its speed, in 1 km/h steps."
            ready={ready && (speeds?.totalLegs ?? 0) > 0}
            {placeholder}
            placeholderHeight={320}
        >
            <div bind:clientWidth={speedWidth}>
                {#if speeds}
                    <SpeedDistributionChart
                        bins={speeds.bins}
                        maxKmh={speeds.maxKmh}
                        medianKmh={speeds.medianKmh}
                        width={Math.max(560, speedWidth)}
                    />
                {/if}
            </div>
        </GuideFigure>

        <div class="guide-prose">
            <p>
                {arc
                    ? 'A day without a sample has no row in the export'
                    : 'A day without an outing has no row in the export'}{#if blank || (ready && spanDays > 1)}:
                    of the <GuideValue value={blank ? null : spanDays.toLocaleString()} /> days from the
                    first to the last, <GuideValue
                        value={blank ? null : dayList.length.toLocaleString()}
                    />
                    {noun(blank ? 2 : dayList.length, 'has', 'have')}
                    {arc ? 'some' : 'one'} and
                    <GuideValue value={blank ? null : emptyDays.toLocaleString()} />
                    {noun(blank ? 2 : emptyDays, 'has', 'have')} none{/if}.
                {#if blank || (ready && farthest && farthest!.km > 0)}
                    The most ground covered in a day is
                    <GuideValue value={blank ? null : formatKm(farthest!.km)} />, on
                    <GuideValue value={blank ? null : formatDay(farthest!.date)} />.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={ready && days.length > 0}
            {placeholder}
            placeholderHeight={220}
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
                    data={{ days: trackDailyKm(days), width: stripsWidth, selected: day }}
                    share={{ name: `${source}-kilometres-per-day`, title: 'Kilometres per day' }}
                />
            </div>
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

    .show-day {
        margin-left: 0.25rem;
        padding: 0.15rem 0.7rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
        vertical-align: middle;
    }

    .show-day:hover {
        border-color: var(--module-accent);
    }
</style>
