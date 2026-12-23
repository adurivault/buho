<script lang="ts">
    import { resolve } from '$app/paths';

    import DayCurves from '#lib/components/guide/DayCurves.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideYearStrips from '#lib/components/guide/GuideYearStrips.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import ShowDay from '#lib/components/guide/ShowDay.svelte';
    import SpeedDistributionChart from '#lib/components/visualizations/guide/SpeedDistributionChart.svelte';
    import DayPath from './DayPath.svelte';

    import {
        getOutings,
        getTrackDayPoints,
        getTrackDays,
        getTrackSummary,
        OUTING_GAP_MINUTES,
        type TrackSource,
    } from '#lib/data/queries/positionsGuideQueries.ts';
    import { getSpeedDistribution } from '#lib/data/queries/positionsQueries.ts';
    import { busiestDay } from '#lib/guide/days.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { formatDay } from '#lib/utils/dates.ts';
    import { formatHoursMinutes } from '#lib/utils/duration.ts';
    import { formatKm, percent, plural } from '#lib/utils/format.ts';
    import {
        arcItemListing,
        dawarichPointListing,
        dayKm,
        garminRecordListing,
        gpxListing,
        longestOuting,
        sportLabel,
        sportRows,
        trackCurves,
        trackMarks,
    } from '#lib/visualizations/positionsGuide.ts';

    /**
     * What a recorder of tracks writes: a Garmin watch's activity files, a
     * Strava archive, or the log of a life, Arc Timeline's or Dawarich's. Three parts: the file
     * and one point of it, one day of points, then every outing or trip, by
     * what it was, how fast it went, and the days it filled.
     *
     * Each guide reads its own source's rows only, as the file holds them:
     * where two recorders overlap, the Explorer counts a minute once, but a
     * guide describes its own export whole.
     */
    interface Props {
        /** The source, for as long as the guide is on screen. */
        source: TrackSource;
    }

    let { source }: Props = $props();

    /** Arc and Dawarich log a life, stays and trips; Garmin and Strava record outings. */
    const arc = $derived(source === 'arc');
    const allDay = $derived(source === 'arc' || source === 'dawarich');

    const STEPS = $derived(
        allDay
            ? [
                  {
                      id: 'positions-file',
                      title: arc ? 'Visits and trips' : 'One line per position',
                  },
                  { id: 'positions-day', title: 'One day' },
                  { id: 'positions-days', title: 'Every trip' },
              ]
            : [
                  { id: 'positions-file', title: 'One file per activity' },
                  { id: 'positions-day', title: 'One day of outings' },
                  { id: 'positions-days', title: 'Every outing' },
              ]
    );

    /** The file's own spelling of one point, or of one trip. */
    const LISTINGS = {
        garmin: { label: 'A record of an activity file, decoded', lines: garminRecordListing },
        strava: { label: 'A point of a GPX file', lines: gpxListing },
        arc: { label: 'A trip of an Arc export', lines: arcItemListing },
        dawarich: { label: 'A point of a Dawarich export', lines: () => dawarichPointListing },
    };
    const listing = $derived(LISTINGS[source]);

    const guide = new Guide({
        module: 'positions',
        // svelte-ignore state_referenced_locally
        source,
        rows: 'positions',
        read: (range) => ({
            summary: getTrackSummary(source, range),
            outings: getOutings(source, range),
            history: getTrackDays(source),
            speeds: getSpeedDistribution(range, source),
        }),
        holds: ({ summary }) => summary.points + summary.visits > 0,
        // The sample is an invented Timeline.
        sampled: false,
    });
    const { blank, ready, day, days } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const outings = $derived(guide.figures?.outings ?? []);
    const speeds = $derived(guide.figures?.speeds);

    const points = guide.ofDay((date) => getTrackDayPoints(source, date));
    const dayPoints = $derived(points.value);
    const curves = $derived(trackCurves(dayPoints));

    const longest = $derived(longestOuting(outings));
    const kinds = $derived(sportRows(outings));
    const farthest = $derived(busiestDay(days));
</script>

<GuideShell
    {guide}
    steps={STEPS}
    unit={allDay ? { one: 'of trips', many: 'of trips' } : { one: 'of tracks', many: 'of tracks' }}
    format={formatKm}
>
    {#snippet lede()}
        {#if source === 'garmin'}
            A Garmin watch records where you are while an activity runs, a run, a ride, a hike: a
            point every second or two, with your heart rate beside it.
        {:else if source === 'strava'}
            Strava keeps every activity you recorded or added, as the file it came in: a point every
            few seconds, each with its time.
        {:else if source === 'dawarich'}
            Dawarich keeps your location history on a server of your own. An app on your phone sends
            it a position every few seconds while you move, and the export hands them all back.
        {:else}
            Arc Timeline, an iPhone app, records where you go all day: the places you stay and the
            trips between them, with a location every few seconds.
        {/if}
    {/snippet}

    <GuideStep id="positions-file">
        <div class="guide-prose">
            <p>
                {#if source === 'garmin'}
                    Each activity is a file of its own, in <code>.fit</code>, a format no text
                    editor opens. Decoded, it is a list of points{#if blank || ready}:
                        <GuideValue value={() => summary!.points.toLocaleString()} /> of them here{/if}.
                    One looks like this:
                {:else if source === 'strava'}
                    The archive has every activity in its folder <code>activities/</code>, in the
                    format it came in: GPX from a phone, FIT from a watch, TCX from older apps, most
                    of them gzipped. A point of a GPX file looks like this{#if blank || ready}, and
                        there are <GuideValue value={() => summary!.points.toLocaleString()} />
                        here{/if}:
                {:else if source === 'dawarich'}
                    The export has one line per position, in a file per month, or a single GeoJSON
                    file when you ask for a period{#if blank || ready}:
                        <GuideValue value={() => summary!.points.toLocaleString()} /> positions here,
                        once those a few steps apart are left out{/if}. One of them, short of twenty
                    more fields:
                {:else}
                    Arc exports one JSON file per month, or per day, with a list of timeline items,
                    each a visit or a trip{#if blank || ready}:
                        <GuideValue value={() => summary!.visits.toLocaleString()} />
                        {plural(summary?.visits, 'visit')} here, and
                        <GuideValue value={() => formatKm(summary!.km)} /> of trips{/if}. A trip has
                    every sample the phone took on the way:
                {/if}
            </p>
        </div>

        <JsonListing lines={listing.lines()} label={listing.label} />

        <div class="guide-prose">
            {#if arc}
                <p>
                    Each sample has its own time zone, which few exports write down, and how the
                    phone was moving. A walk of ten minutes has more of them than a map can show, so
                    this guide reads one every 30 seconds or 200 metres{#if blank || ready}:
                        <GuideValue value={() => summary!.points.toLocaleString()} /> in all{/if}.
                </p>
            {:else if source === 'dawarich'}
                <p>
                    A position comes with whatever the phone knew at that moment, down to the
                    battery it had left and the Wi-Fi it was on. What it does not have is the time
                    of day: the instant is there, the time zone is not, so the clock is worked out
                    from where you were.
                </p>
                <p>
                    Nothing says where you stayed either. A phone at rest sends nothing, so the
                    stays are the silences: five minutes or more without a position, both ends of it
                    within a kilometre{#if blank || ready}. There are
                        <GuideValue value={() => summary!.visits.toLocaleString()} /> here{/if}.
                    Dawarich also suggests visits and trips of its own, which are in the archive and
                    not in this guide. Nor are the positions it copied from an old Google Timeline:
                    their own export says more.
                </p>
            {:else}
                <p>
                    {#if source === 'strava'}
                        A watch that also syncs to Garmin Connect puts the same activities in both
                        exports.
                    {/if}
                    An outing, in this guide, is a series of points in one sport with no gap longer than
                    {OUTING_GAP_MINUTES} minutes{#if blank || ready}:
                        <GuideValue value={() => summary!.outings.toLocaleString()} />
                        of them here{#if blank || summary!.withHeart > 0}, and <GuideValue
                                value={() => percent(summary!.withHeart / summary!.points)}
                            /> of the points have a heart rate{/if}{/if}.
                </p>
            {/if}
        </div>
    </GuideStep>

    <GuideStep id="positions-day">
        <div class="guide-prose">
            <p>
                Joined up, a day’s points are the path you took{#if blank || (ready && day && dayPoints.length > 0)}:
                    <GuideValue value={() => dayPoints.length.toLocaleString()} />
                    {plural(dayPoints.length, 'point')} and
                    <GuideValue value={() => formatKm(dayKm(dayPoints))} /> on the day shown{/if}.
                {#if allDay}
                    On the line, the long marks are {arc ? 'visits' : 'stays'}, from arrival to
                    departure, and the ticks are the {arc ? 'samples' : 'positions'} of the trips between
                    them.
                {:else}
                    On the line, each tick is a point; the gaps are the hours between outings.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="Midnight to midnight. Hover a mark to find it on the map."
            placeholderHeight={460}
            bare
        >
            <DayPath points={dayPoints} marks={trackMarks(dayPoints, arc ? 'A visit' : 'A stay')} />
        </GuideFigure>

        {#if !allDay}
            <div class="guide-prose">
                <p>
                    Each point also has what the watch or the phone measured there: its speed, and
                    the heart rate and altitude where a sensor gave them. Against the clock, the
                    same day:
                </p>
            </div>

            <GuideFigure
                caption="Speed, heart rate and altitude, on the clock of the day picked above."
                ready={curves.length > 0}
                empty="This day has no speed, heart rate or altitude to draw."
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

    <GuideStep id="positions-days">
        <div class="guide-prose">
            <p>
                {#if arc}
                    Arc names the activity of every trip, from walking to the train{#if blank || (ready && kinds.length > 0)}:
                        here, mostly <GuideValue value={() => kinds[0].label.toLowerCase()} />, <GuideValue
                            value={() => kinds[0].figure}
                        />{/if}.
                {:else if source === 'dawarich'}
                    A trip here is a series of positions with no gap longer than {OUTING_GAP_MINUTES}
                    minutes, on foot or by train alike, since the export never says how you moved{#if blank || ready}:
                        <GuideValue value={() => summary!.outings.toLocaleString()} />
                        {plural(summary?.outings, 'trip')}, and
                        <GuideValue value={() => formatKm(summary!.km)} /> in all{/if}.
                    {#if blank || (ready && longest)}
                        The longest is
                        <GuideValue value={() => formatKm(longest!.km)} />, on
                        <GuideValue value={() => formatDay(longest!.date)} />, in
                        <GuideValue value={() => formatHoursMinutes(longest!.seconds)} />.
                        {#if ready && longest}
                            <ShowDay date={longest.date} />
                        {/if}
                    {/if}
                {:else}
                    Each activity names its sport{#if blank || (ready && kinds.length > 0)}:
                        <GuideValue value={() => kinds.length.toLocaleString()} />
                        {plural(kinds.length, 'sport')} here, the most ground covered
                        <GuideValue value={() => kinds[0].label.toLowerCase()} />,
                        <GuideValue value={() => kinds[0].figure} />{/if}.
                    {#if blank || (ready && longest)}
                        The longest outing is
                        <GuideValue value={() => formatKm(longest!.km)} /> of
                        <GuideValue value={() => sportLabel(longest!.sport).toLowerCase()} />, on
                        <GuideValue value={() => formatDay(longest!.date)} />, in
                        <GuideValue value={() => formatHoursMinutes(longest!.seconds)} />.
                        {#if ready && longest}
                            <ShowDay date={longest.date} />
                        {/if}
                    {/if}
                {/if}
            </p>
        </div>

        {#if source !== 'dawarich'}
            <GuideFigure
                caption={arc
                    ? 'Trips by activity, in kilometres.'
                    : 'Outings by sport, in kilometres.'}
                ready={kinds.length > 0}
                empty={arc ? 'No trip here.' : 'No outing here.'}
                placeholderHeight={260}
            >
                <RankedBars rows={kinds} label={arc ? 'Trips by activity' : 'Outings by sport'} />
            </GuideFigure>
        {/if}

        <div class="guide-prose">
            <p>
                Between two points, the distance and the time give a speed, and {#if source === 'dawarich'}that
                    gives the way of moving away: walking, cycling and driving make separate peaks{:else if arc}each
                    activity has its own range: walking, cycling and driving make separate peaks{:else}each
                    sport has its own range: running, cycling and walking make separate peaks{/if}{#if blank || (ready && speeds!.totalLegs > 0)}.
                    Half of the points here are under
                    <GuideValue
                        value={() => `${Math.round(speeds!.medianKmh).toLocaleString()} km/h`}
                    />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every point by its speed, in 1 km/h steps."
            ready={(speeds?.totalLegs ?? 0) > 0}
            empty="No point here has a speed."
            placeholderHeight={320}
        >
            {#if speeds}
                <SpeedDistributionChart {speeds} />
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Day by day, the {allDay ? 'trips' : 'outings'} add up to the squares below, darker the
                farther you went.
                {#if blank || (ready && farthest && farthest!.value > 0)}
                    The most ground covered in a day is
                    <GuideValue value={() => formatKm(farthest!.value)} />, on
                    <GuideValue value={() => formatDay(farthest!.date)} />.
                    {#if ready && farthest}
                        <ShowDay date={farthest.date} />
                    {/if}
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            placeholderHeight={220}
        >
            <GuideYearStrips
                legend="Km / day"
                format={formatKm}
                share={{ name: `${source}-kilometres-per-day`, title: 'Kilometres per day' }}
            />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/positions/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/positions/others')}>More charts</a>
        </div>
    </GuideStep>
</GuideShell>
