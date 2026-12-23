<script lang="ts">
    import { resolve } from '$app/paths';
    import type { WeekHourCell } from '#lib/data/queries/common.ts';
    import {
        RUN_GAP_MINUTES,
        getDayViewings,
        getRuns,
        getSeriesDays,
        getShowMonths,
        getViewingPoints,
        getWatchingDays,
        getWatchingPlaces,
        getWatchingSummary,
        getWatchingWeek,
        type ShowMonth,
        type ViewingPoint,
    } from '#lib/data/queries/watchingGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { formatDuration, formatDurationLong } from '#lib/utils/duration.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import { topTotal } from '#lib/utils/totals.ts';
    import { seriesSpansChart } from '#lib/visualizations/d3/seriesSpans.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';
    import {
        longestViewing,
        minuteRows,
        runRows,
        seriesSpans,
        viewingListing,
        viewingMarks,
    } from '#lib/visualizations/watchingGuide.ts';

    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import GuideConstellation from '#lib/components/guide/GuideConstellation.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideWeek from '#lib/components/guide/GuideWeek.svelte';
    import GuideYearStrips from '#lib/components/guide/GuideYearStrips.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import BarChartRace from '#lib/components/visualizations/BarChartRace.svelte';

    /**
     * What a Netflix export says about what was watched, in three parts: one row
     * and the title that has to say everything, then what a start and a length
     * give, an evening and its episodes in a row, then the years.
     */

    const STEPS = [
        { id: 'watching-row', title: 'One row per sitting' },
        { id: 'watching-evening', title: 'Evenings, and the next episode' },
        { id: 'watching-years', title: 'Every series at once' },
    ];

    const guide = new Guide({
        module: 'watching',
        source: 'netflix',
        rows: 'viewings',
        read: (range) => ({
            summary: getWatchingSummary(range),
            history: getWatchingDays(),
            places: getWatchingPlaces(range),
            runs: getRuns(range),
            series: getSeriesDays(range),
            points: getViewingPoints(range),
        }),
        holds: ({ summary }) => summary.viewings > 0,
    });
    const { blank, ready, day, period } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const places = $derived(guide.figures?.places);
    const runs = $derived(guide.figures?.runs ?? []);
    const spans = $derived(seriesSpans(guide.figures?.series ?? []));
    const points = $derived(guide.figures?.points ?? []);
    const topDevice = $derived(places?.devices[0] ?? null);
    const longest = $derived(runs[0] ?? null);

    /* --- one day, and the sitting picked in it ------------------------------------ */

    const viewings = guide.ofDay(getDayViewings);
    let picked = $state.raw<{ day: string | null; index: number } | null>(null);
    const index = $derived(
        picked !== null && picked.day === day ? picked.index : longestViewing(viewings.value)
    );
    const viewing = $derived(viewings.value[index] ?? null);

    /* --- every week, every month --------------------------------------------------- */

    const weekly = guide.alongside<WeekHourCell[]>([], () => '', getWatchingWeek);
    const peak = $derived(peakCell(weekly.value));
    const monthly = guide.alongside<ShowMonth[]>([], () => '', getShowMonths);
    const topShow = $derived(
        topTotal(
            monthly.value,
            (month) => month.name,
            (month) => month.value
        )
    );

    const viewingTooltip = ({ show, episode, minutes, at }: ViewingPoint) => ({
        title: show,
        lines: [
            episode,
            `${formatDay(at)}, ${at.slice(11, 16)}, for ${formatDuration(minutes)}`,
        ].filter(Boolean),
    });
</script>

<GuideShell
    {guide}
    steps={STEPS}
    unit={{ one: 'watched', many: 'watched' }}
    format={formatDurationLong}
    sample="an invented account"
>
    {#snippet lede()}
        Ask Netflix for your personal information and it sends a zip of small spreadsheets: ratings,
        searches, devices, and one with a row for every time something played, on every profile of
        the account. It has the minute it started and how long it ran, which is enough to find every
        evening again, down to the episode.
    {/snippet}
    {#snippet detail()}
        <GuideValue value={() => summary!.viewings.toLocaleString()} />
        {plural(summary?.viewings, 'viewing')}
    {/snippet}

    <GuideStep id="watching-row">
        <div class="guide-prose">
            <p>
                The file is <code>ViewingActivity.csv</code>, in the folder
                <code>CONTENT_INTERACTION</code>. A row is one sitting in front of one title, not
                one title: an episode left halfway and finished the next day is two{#if blank || (ready && summary!.resumed > 0)}.
                    Here, <GuideValue value={() => summary!.resumed.toLocaleString()} />
                    {plural(summary?.resumed, 'row')} came back to a title already started{/if}. A
                row looks like this:
            </p>
        </div>

        <JsonListing
            lines={viewingListing(viewing)}
            syntax="sqlite"
            label={viewing ? 'The viewing you picked, as the file has it' : 'An example viewing'}
        />

        <div class="guide-prose">
            <p>
                {viewing
                    ? 'This one is the viewing picked in the day further down.'
                    : 'This one is invented.'} The title is all there is about what you watched. Series,
                season and episode are written in one go, in the language of the account, and a film is
                just its name{#if blank || ready}:
                    <GuideValue value={() => summary!.episodes.toLocaleString()} />
                    {plural(summary?.episodes, 'episode')} of
                    <GuideValue value={() => summary!.series.toLocaleString()} />
                    series here, and
                    <GuideValue value={() => summary!.films.toLocaleString()} />
                    {plural(summary?.films, 'film')}{/if}. There is no genre, no cast, and nothing
                on how long the whole title is, so a short row can be a short episode or one you
                gave up on.
            </p>
            <p>
                <code>Attributes</code> says when a title started by itself{#if blank || (ready && summary!.autoplayed > 0)},
                    as
                    <GuideValue value={() => percent(summary!.autoplayed / summary!.viewings)} /> of these
                    did{/if}. Trailers and clips have rows of their own, marked in
                <code>Supplemental Video Type</code>, and are left out of everything on this page.
                The rest of a row is about where: the country, and the device{#if blank || (ready && topDevice)},
                    a <GuideValue
                        value={() =>
                            topDevice!.name === 'TV' ? 'TV' : topDevice!.name.toLowerCase()}
                    />
                    most of the time here{/if}.
            </p>
            <p>
                Everyone on the account is in the same file, told apart by <code>
                    Profile Name
                </code>{#if blank || (ready && summary!.profiles > 1)}:
                    <GuideValue value={() => summary!.profiles.toLocaleString()} /> profiles count here{/if}.
                Nothing says which one is yours, so they all count until you choose, under
                <em>Add more</em> at the top of the page.
            </p>
        </div>

        <GuideFigure
            caption="Time watched on each kind of device, and by each profile."
            ready={places !== undefined && places.devices.length > 0}
            placeholderHeight={220}
        >
            {#if places}
                <div class="columns">
                    <section aria-label="Devices">
                        <h3>Devices</h3>
                        <RankedBars rows={minuteRows(places.devices)} label="Devices" verbatim />
                    </section>
                    <section aria-label="Profiles">
                        <h3>Profiles</h3>
                        <RankedBars rows={minuteRows(places.profiles)} label="Profiles" verbatim />
                    </section>
                </div>
            {/if}
        </GuideFigure>
    </GuideStep>

    <GuideStep id="watching-evening">
        <div class="guide-prose">
            <p>
                <code>Start Time</code> is in UTC, whatever the country of the row, and shown here
                in this browser’s time zone. With <code>Duration</code>, it lays an evening out from
                one episode to the next{#if blank || (ready && viewings.value.length > 0)}:
                    <GuideValue value={() => viewings.value.length.toLocaleString()} />
                    {plural(viewings.value.length, 'viewing')} on the day shown{/if}.
                {#if blank || (ready && peak)}
                    Over all the weeks, you watch the most on
                    <GuideValue value={() => `${WEEKDAY_NAMES[peak!.dow]}s`} /> around
                    <GuideValue value={() => hourLabel(peak!.hour)} />.
                {/if}
            </p>
        </div>

        <GuideFigure
            id="watching-day"
            caption="Each bar is as long as you watched. Click one to show its row at the top."
            placeholderHeight={150}
            bare
        >
            {#if day}
                <DayPicker />
                <DayLine
                    marks={viewingMarks(viewings.value)}
                    selected={String(index)}
                    label="Everything watched on {formatDay(day)}"
                    onSelect={(id) => (picked = { day, index: Number(id) })}
                />
            {/if}
        </GuideFigure>

        <GuideFigure
            caption="Time watched in each hour of each weekday, over {period.label}."
            ready={weekly.value.length > 0}
            placeholderHeight={300}
        >
            <GuideWeek
                cells={weekly.value}
                label="Time watched by weekday and hour"
                legend="Minutes watched"
                format={formatDuration}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The file has no word for “one more”, but it can be worked out: when an episode
                starts less than {RUN_GAP_MINUTES} minutes after the last one of the same series ended,
                the two were watched in a row{#if blank || (ready && longest)}. It happened
                    <GuideValue value={() => runs.length.toLocaleString()} />
                    {plural(runs.length, 'time')} here, the longest with
                    <GuideValue value={() => longest!.episodes.toLocaleString()} /> episodes of
                    <GuideValue value={() => longest!.show} />, over
                    <GuideValue value={() => formatDurationLong(longest!.minutes)} />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The most episodes of one series in a row."
            ready={runs.length > 0}
            empty="No two episodes in a row in this export."
            placeholderHeight={300}
        >
            <RankedBars rows={runRows(runs)} label="Longest runs" verbatim />
        </GuideFigure>
    </GuideStep>

    <GuideStep id="watching-years">
        <div class="guide-prose">
            <p>
                Laid out by date, a series has a shape. One finished in a week is a block; one with
                a year between its seasons is two, far apart. Below are the series that took the
                most time, in the order you started them.
            </p>
        </div>

        <GuideFigure
            caption="A row per series, a bar per day, as tall as the episodes watched that day."
            ready={spans.length > 0}
            empty="No series in this export."
            placeholderHeight={420}
        >
            <ChartFrame
                chart={(width) => seriesSpansChart(spans, { width })}
                minWidth={620}
                share={{ name: 'series-days', title: 'Series, day by day' }}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The same series added up month by month make a race, where a bar stops growing after
                the last episode.
                {#if blank || (ready && topShow)}
                    Over {period.range ? period.label : 'the whole history'},
                    <GuideValue value={() => topShow!.name} /> comes first, with
                    <GuideValue value={() => formatDuration(topShow!.value)} />.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="A running total per series, month by month."
            ready={monthly.value.length > 0}
            empty="No series in this export."
            placeholderHeight={420}
            bare
        >
            <BarChartRace
                trackId="watching-series-race"
                title="Series over time"
                showTitle={false}
                rows={monthly.value}
                formatValue={formatDuration}
                ariaLabel="Bar chart race of the time watched of each series"
                loadingLabel="Loading the series race…"
                minWidth={600}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Then every row at once: a dot where each one started, by date and time of day, and
                under them the days of each year, films included.
            </p>
        </div>

        <GuideFigure
            caption="One dot per viewing, at the time it started. Hover a dot to see the title; click it to open its day above."
            ready={points.length > 0}
            placeholderHeight={480}
            bare
        >
            <GuideConstellation {points} tooltip={viewingTooltip} />
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={guide.days.length > 0}
            placeholderHeight={240}
        >
            <GuideYearStrips
                legend="Minutes watched / day"
                format={formatDuration}
                share={{ name: 'watching-calendar', title: 'Time watched by day' }}
            />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/watching/explore')}>Open the Explorer</a>
        </div>
    </GuideStep>
</GuideShell>

<style>
    .columns {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 2rem;
    }

    @media (max-width: 720px) {
        .columns {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    h3 {
        margin: 0 0 0.75rem;
        font-size: var(--text-body);
        font-weight: 600;
    }
</style>
