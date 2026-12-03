<script lang="ts">
    import { onMount, tick } from 'svelte';
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { uiStore, setListeningGuideScrollTop } from '#lib/stores/uiStore.svelte.ts';
    import { listeningMeasure } from '#lib/stores/listeningMeasure.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { SITE_URL } from '#lib/seo.ts';
    import { trackControl } from '#lib/analytics.ts';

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
    import ConstellationChart from '#lib/components/visualizations/ConstellationChart.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';
    import BarChartRace, { type RaceRow } from '#lib/components/visualizations/BarChartRace.svelte';
    import DiscoverySediment from '#lib/components/visualizations/guide/DiscoverySediment.svelte';
    import ReasonBars from '#lib/components/visualizations/guide/ReasonBars.svelte';

    import {
        getAllConnectablePoints,
        getMacroStats,
        type ConnectablePoint,
        type MacroStats,
    } from '#lib/data/queries/behaviorQueries.ts';
    import {
        getDailyListeningCalendar,
        getHourWeekdayMinutes,
        type DailyCalendarPoint,
        type HourWeekdayCell,
    } from '#lib/data/queries/temporalQueries.ts';
    import { getTopArtistsMonthly } from '#lib/data/queries/artistQueries.ts';
    import {
        getMonthlyDiscoveryCohorts,
        type MonthlyCohortPoint,
    } from '#lib/data/queries/discoveryQueries.ts';
    import {
        getDayPlays,
        getListeningSummary,
        getPlayFlags,
        getPlayLengthBins,
        getPlayReasons,
        getPresenceByMonth,
        getStoredSpotifyRow,
        type DayPlay,
        type ListeningSummary,
        type PlayFlags,
        type PlayLengthBin,
        type PlayReasons,
        type PresenceCell,
        type StoredSpotifyRow,
    } from '#lib/data/queries/listeningGuideQueries.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';

    import { listeningClockChart } from '#lib/visualizations/d3/listeningCharts.ts';
    import {
        playLengthChart,
        presenceLanesChart,
    } from '#lib/visualizations/d3/listeningGuideCharts.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import type { RecordLine } from '#lib/visualizations/jsonListing.ts';
    import {
        EXAMPLE_ROW,
        busiestLane,
        countryName,
        defaultPlay,
        entryFromStoredRow,
        isThrownAway,
        monthsBetween,
        percent,
        playDays,
        playMarks,
        presenceLanes,
        rowListing,
        summarisePlayLengths,
    } from '#lib/visualizations/listeningGuide.ts';
    import { pickFocusDay } from '#lib/visualizations/listeningStory.ts';
    import { longestDailyStreak } from '#lib/utils/streak.ts';
    import { formatDuration, formatDurationLong } from '#lib/utils/duration.ts';
    import { MEASURE_OPTIONS, formatMeasure, measureAxisLabel } from '#lib/utils/measure.ts';

    /**
     * What a Spotify streaming history holds, read the way it is built: the
     * files, one play, one day of plays, then every play and what the fields
     * add up to.
     *
     * Short sentences between figures. Every sentence holds for any history and
     * is rendered on the server for whoever arrives from a search; the reader's
     * own figures sit apart, in the notes. It describes the data and how to
     * read it, and draws no conclusion about the person.
     */

    const listening = moduleById('listening');

    const STEPS = [
        { id: 'listening-export', title: 'The export', part: 'The file' },
        { id: 'listening-row', title: 'One play' },
        { id: 'listening-day', title: 'One day, rebuilt', part: 'Zoom in' },
        { id: 'listening-plays', title: 'Every play', part: 'Zoom out' },
        { id: 'listening-skips', title: 'Skips' },
        { id: 'listening-reasons', title: 'Why plays start and stop' },
        { id: 'listening-places', title: 'Your devices and your trips' },
        { id: 'listening-flags', title: 'Shuffle, offline, private sessions' },
        { id: 'listening-rhythm', title: 'Your week and your years' },
        { id: 'listening-artists', title: 'Your artists over time' },
        { id: 'listening-new', title: 'New music, old music' },
        { id: 'listening-totals', title: 'Totals' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Inside a Spotify streaming history';
    const DESCRIPTION =
        "What Spotify's extended streaming history records about every play: ms_played, reason_start, conn_country, incognito_mode and more, read play by play.";

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/listening/guide`,
        about: { '@type': 'Thing', name: 'Spotify extended streaming history' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.listening && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('listening'));
    const noteLabel = $derived(sample ? 'In the sample' : 'In your export');

    let sampling = $state(false);

    /** The sample is built on request and behind a dynamic import, as on the welcome. */
    async function loadSample() {
        sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo('listening');
        } finally {
            sampling = false;
        }
    }

    /**
     * What the charts count. Shared with the Explorer, and not always a choice:
     * a history of Last.fm scrobbles carries no duration on any row, so there
     * the guide counts plays and the toggle is not shown.
     */
    const measure = $derived(listeningMeasure.measure);

    function pickMeasure(key: string) {
        trackControl('listening-guide', 'measure', key);
        listeningMeasure.set(key as Measure);
    }

    let loaded = $state(false);
    let summary = $state<ListeningSummary | null>(null);
    let points = $state.raw<ConnectablePoint[]>([]);
    let lengths = $state<PlayLengthBin[]>([]);
    let reasons = $state<PlayReasons>({ start: [], end: [] });
    let presence = $state<PresenceCell[]>([]);
    let flags = $state<PlayFlags | null>(null);
    let clock = $state<HourWeekdayCell[]>([]);
    let macro = $state<MacroStats | null>(null);
    let cohorts = $state.raw<MonthlyCohortPoint[]>([]);
    let calendar = $state<DailyCalendarPoint[]>([]);
    let raceRows = $state.raw<RaceRow[]>([]);

    // One pass over a table the import has already finished building. Dropped
    // when the plays go (a removal, or another import under way) and read again
    // when they are back, since a new export changes every figure.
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
                [summary, points, lengths, reasons, presence, flags, clock, macro, cohorts] =
                    await Promise.all([
                        getListeningSummary(),
                        getAllConnectablePoints(),
                        getPlayLengthBins(),
                        getPlayReasons(),
                        getPresenceByMonth(),
                        getPlayFlags(),
                        getHourWeekdayMinutes(),
                        getMacroStats(),
                        getMonthlyDiscoveryCohorts(),
                    ]);
                loaded = true;
            } finally {
                reading = false;
            }
        })();
    });

    // The calendar and the race are the queries whose numbers are the measure itself.
    let measureFor: Measure | null = null;
    $effect(() => {
        const active = measure;
        if (!hasData) {
            measureFor = null;
            return;
        }
        if (measureFor === active) return;
        measureFor = active;
        Promise.all([getDailyListeningCalendar(active), getTopArtistsMonthly(null, active)]).then(
            ([days, artists]) => {
                // A slower earlier measure must not land on top of the current one.
                if (measureFor !== active) return;
                calendar = days;
                raceRows = artists.map((row) => ({
                    month: row.month,
                    name: row.artist,
                    value: row.value,
                }));
            }
        );
    });

    const ready = $derived(hasData && loaded);
    const placeholder = $derived(
        hasData ? 'Reading your export…' : 'Drawn from your export, in this tab, once it is loaded.'
    );
    const spotifyLoaded = $derived(summary?.sources.includes('spotify') ?? false);
    const onlyScrobbles = $derived(
        summary !== null &&
            summary.sources.length > 0 &&
            summary.sources.every((source) => source === 'lastfm')
    );

    /* --- the file ---------------------------------------------------------------- */

    /** The zip as Spotify sends it, folded, with the row count once there is one. */
    const exportLines = $derived<RecordLine[]>([
        { value: 'my_spotify_data.zip', tone: 'plain', note: 'What Spotify emails you' },
        { indent: 1, value: 'Spotify Extended Streaming History/', tone: 'plain' },
        {
            indent: 2,
            value: 'Streaming_History_Audio_2016-2019_0.json',
            tone: 'plain',
            note: 'Plays, a few years per file',
        },
        { indent: 2, value: 'Streaming_History_Audio_2019-2022_1.json', tone: 'plain' },
        { indent: 2, value: '…', tone: 'plain' },
        {
            indent: 2,
            value: 'Streaming_History_Video_2020-2024.json',
            tone: 'plain',
            note: 'Video plays, when there are any',
        },
        {
            value: '[ { …a play… }, { …a play… }, … ]',
            tone: 'plain',
            note:
                ready && summary
                    ? `${summary.plays.toLocaleString()} rows across the files`
                    : 'In each file, one row per play',
        },
    ]);

    /* --- one play, one day ------------------------------------------------------- */

    const dayList = $derived(playDays(points));
    let picked = $state<string | null>(null);
    /** The day on screen: the one picked, or a busy but ordinary one. */
    const day = $derived(
        picked && dayList.includes(picked) ? picked : (pickFocusDay(points)?.date ?? null)
    );

    function openDay(date: string) {
        picked = date;
        document.getElementById('listening-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayPlays = $state.raw<DayPlay[]>([]);
    /** The picked play, by its place in the day: timestamps repeat within a second. */
    let selectedIndex = $state<number | null>(null);
    const selectedPlay = $derived(
        selectedIndex === null ? null : (dayPlays[selectedIndex]?.playedAt ?? null)
    );
    let playsFor: string | null = null;
    $effect(() => {
        const current = day;
        if (!current) {
            playsFor = null;
            dayPlays = [];
            return;
        }
        if (current === playsFor) return;
        playsFor = current;
        getDayPlays(current).then((rows) => {
            if (playsFor !== current) return;
            dayPlays = rows;
            const opening = defaultPlay(rows);
            selectedIndex = opening ? rows.indexOf(opening) : null;
        });
    });

    const marks = $derived(playMarks(dayPlays));
    const dayMinutes = $derived(
        dayPlays.reduce((sum, play) => sum + (play.msPlayed ?? 0), 0) / 60_000
    );
    const dayThrownAway = $derived(dayPlays.filter(isThrownAway).length);

    let storedRow = $state<StoredSpotifyRow | null>(null);
    let rowFor: string | null = null;
    $effect(() => {
        const playedAt = selectedPlay;
        if (!playedAt) {
            rowFor = null;
            storedRow = null;
            return;
        }
        if (playedAt === rowFor) return;
        rowFor = playedAt;
        getStoredSpotifyRow(playedAt).then((row) => {
            if (rowFor === playedAt) storedRow = row;
        });
    });

    const ownRow = $derived(ready && storedRow !== null);
    const rowLines = $derived(
        ownRow && storedRow
            ? rowListing(entryFromStoredRow(storedRow), formatMoment(storedRow.playedAt))
            : rowListing(EXAMPLE_ROW)
    );

    /* --- every play ---------------------------------------------------------------- */

    const matchedColor = $derived.by(() => {
        void themeStore.theme;
        return peakColor('listening');
    });

    let plotWidth = $state(0);
    const plotHeight = $derived(Math.round(Math.min(640, Math.max(420, plotWidth * 0.6))));

    function playTooltip(meta: Record<string, unknown>) {
        const playedAt = typeof meta.playedAt === 'string' ? meta.playedAt : '';
        return {
            title: (meta.track as string) ?? 'Unknown track',
            lines: [
                (meta.artist as string) ?? '',
                `${formatDay(playedAt.slice(0, 10))}, ${playedAt.slice(11, 16)}`,
            ],
            hint: 'Click to open this day',
        };
    }

    /* --- the fields ------------------------------------------------------------------ */

    const lengthSummary = $derived(summarisePlayLengths(lengths));

    function reasonShare(side: 'start' | 'end', code: string): number | null {
        const counts = reasons[side];
        const total = counts.reduce((sum, count) => sum + count.plays, 0);
        if (total === 0) return null;
        return (counts.find((count) => count.reason === code)?.plays ?? 0) / total;
    }

    const startedOnTrackdone = $derived(reasonShare('start', 'trackdone'));

    const months = $derived(
        summary?.firstDate && summary.lastDate
            ? monthsBetween(summary.firstDate.slice(0, 7), summary.lastDate.slice(0, 7))
            : []
    );
    const deviceLanes = $derived(
        presenceLanes(presence, 'device').map((lane) => ({ ...lane, label: lane.lane }))
    );
    const countryLanes = $derived(
        presenceLanes(presence, 'country').map((lane) => ({
            ...lane,
            label: countryName(lane.lane),
        }))
    );
    const home = $derived(busiestLane(countryLanes));

    /* --- zooming out ----------------------------------------------------------------- */

    const DAY_LABELS = [
        'Sunday',
        'Monday',
        'Tuesday',
        'Wednesday',
        'Thursday',
        'Friday',
        'Saturday',
    ];

    const cellValue = $derived((cell: HourWeekdayCell) =>
        measure === 'plays' ? cell.plays : cell.minutes
    );

    const peakCell = $derived.by(() => {
        let best: HourWeekdayCell | null = null;
        for (const cell of clock) {
            if (!best || cellValue(cell) > cellValue(best)) best = cell;
        }
        return best;
    });

    const streak = $derived(longestDailyStreak(calendar.map((entry) => entry.date)));

    /* --- wording --------------------------------------------------------------------- */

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

    /** A stored local time, worded: "16 July 2022, 00:35". */
    function formatMoment(stamp: string): string {
        const parsed = new Date(stamp.replace(' ', 'T'));
        if (Number.isNaN(parsed.getTime())) return stamp;
        return parsed.toLocaleString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    }

    /* --- chart widths ---------------------------------------------------------------- */

    // Measured so each chart fills its card; the card has 1rem of padding a side.
    let lengthWidth = $state(0);
    let laneWidth = $state(0);
    let clockWidth = $state(0);
    let stripsWidth = $state(0);

    /* --- scroll position ------------------------------------------------------------- */

    // The guide is long; coming back from the Explorer should not send the
    // reader to the top of it again.
    function handleScroll(event: Event) {
        setListeningGuideScrollTop((event.target as HTMLElement).scrollTop);
    }

    // The teardown is onMount's return rather than an onDestroy: this page is
    // rendered on the server, where onDestroy runs too and there is no document.
    onMount(() => {
        const content = document.querySelector('.listening-content');
        if (!(content instanceof HTMLElement)) return;
        tick()
            .then(tick)
            .then(() => {
                if (uiStore.listeningGuideScrollTop > 0) {
                    content.scrollTop = uiStore.listeningGuideScrollTop;
                }
                content.addEventListener('scroll', handleScroll, { passive: true });
            });
        return () => {
            content.removeEventListener('scroll', handleScroll);
            setListeningGuideScrollTop(content.scrollTop);
        };
    });
</script>

<Seo
    title="Spotify streaming history, explained play by play — Buho"
    description={DESCRIPTION}
    jsonLd={articleLd}
/>

{#snippet measureToggle()}
    {#if listeningMeasure.selectable}
        <MeasureToggle
            options={MEASURE_OPTIONS}
            label="Count"
            value={measure}
            onChange={pickMeasure}
        />
    {/if}
{/snippet}

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Listening guide" title={TITLE}>
        {#snippet lede()}
            <p>
                Spotify sends your extended streaming history as JSON files. This guide starts from
                those files, zooms in to one play and one day, then back out to all of them.
            </p>
        {/snippet}

        {#if hasData}
            <GuideNote label={noteLabel}>
                {#if summary && ready}
                    <strong>{summary.plays.toLocaleString()}</strong>
                    {summary.plays === 1
                        ? 'play'
                        : 'plays'}{#if summary.firstDate && summary.lastDate}, from
                        <strong>{formatDay(summary.firstDate)}</strong> to
                        <strong>{formatDay(summary.lastDate)}</strong>{/if}.
                    {#if sample}Invented, but shaped like a real history.{/if}
                {:else}
                    Reading your export…
                {/if}
            </GuideNote>
        {:else}
            <GuideStart module={listening} onSample={loadSample} {sampling} />
        {/if}
    </GuideHero>

    <GuideStep {...step('listening-export')} kicker="my_spotify_data.zip">
        <div class="guide-prose">
            <p>Your history is a zip of JSON files listing every play.</p>
        </div>

        <JsonListing lines={exportLines} label="The export, folded" />
    </GuideStep>

    <GuideStep {...step('listening-row')} kicker="one row">
        <div class="guide-prose">
            <p>
                Each row says what played and when it ended.
                {#if ownRow}This one is the play picked in the next step.{:else}This one is
                    invented.{/if}
            </p>
        </div>

        <JsonListing
            lines={rowLines}
            label={ownRow ? 'The play you picked, as the export records it' : 'An example play'}
        />

        {#if ready && !ownRow && selectedPlay}
            <GuideNote label={noteLabel}>
                {#if spotifyLoaded}
                    That play did not come from Spotify, so this is the example row.
                {:else}
                    Deezer and Last.fm keep fewer fields than this, so this is the example row.
                {/if}
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('listening-day')} kicker="one day">
        <div class="guide-prose">
            <p>The plays of one day. Each bar is as long as the play lasted.</p>
        </div>

        <GuideFigure
            caption="Pale bars are skips. Click a play to show its row in step 2."
            ready={ready && day !== null}
            {placeholder}
            placeholderHeight={150}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            {#if day}
                <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                <DayLine
                    {marks}
                    selected={selectedIndex === null ? null : String(selectedIndex)}
                    label="Every play of {formatDay(day)}"
                    onSelect={(id) => (selectedIndex = Number(id))}
                />
            {/if}
        </GuideFigure>

        {#if ready && day && dayPlays.length > 0}
            <GuideNote label={noteLabel}>
                <strong>{dayPlays.length}</strong>
                {dayPlays.length === 1 ? 'play' : 'plays'} that day,
                <strong>{formatDuration(dayMinutes)}</strong> of music,
                <strong>{dayThrownAway}</strong> skipped.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('listening-plays')} kicker="ts">
        <div class="guide-prose">
            <p>All plays, by date and by time of day.</p>
        </div>

        <GuideFigure
            caption="Hover a dot to see the track. Click one to open its day in step 3."
            ready={ready && points.length > 0}
            {placeholder}
            placeholderHeight={480}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
        >
            <div class="plot" bind:clientWidth={plotWidth}>
                {#if plotWidth > 0}
                    <ConstellationChart
                        data={points}
                        width={plotWidth}
                        height={plotHeight}
                        {matchedColor}
                        formatTooltip={playTooltip}
                        onPointPick={(meta) => {
                            if (typeof meta.playedAt === 'string')
                                openDay(meta.playedAt.slice(0, 10));
                        }}
                    />
                {/if}
            </div>
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('listening-skips')} kicker="ms_played">
        <div class="guide-prose">
            <p>
                Spotify only counts a play after 30 seconds. Plays left of the line were skipped
                before that.
            </p>
        </div>

        <GuideFigure
            caption="Every play by how long it lasted, in five-second bars. The last bar holds everything over ten minutes."
            ready={ready && !onlyScrobbles}
            placeholder={onlyScrobbles
                ? 'A Last.fm scrobble records no duration, so there is nothing to draw here.'
                : placeholder}
            placeholderHeight={300}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <div bind:clientWidth={lengthWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        playLengthChart(data.bins, { width: Math.max(560, data.width) })}
                    data={{ bins: lengths, width: lengthWidth }}
                    share={{ name: 'play-lengths', title: 'How long each play lasted' }}
                />
            </div>
        </GuideFigure>

        {#if ready && lengthSummary.plays > 0}
            <GuideNote label={noteLabel}>
                <strong>{percent(lengthSummary.shortShare)}</strong> of the plays ended before 30
                seconds, <strong>{lengthSummary.short.toLocaleString()}</strong> in all.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('listening-reasons')} kicker="reason_start · reason_end">
        <div class="guide-prose">
            <p>reason_start and reason_end say why each play started and stopped.</p>
        </div>

        <GuideFigure
            caption="Share of plays by starting reason, left, and stopping reason, right."
            ready={ready && reasons.start.length + reasons.end.length > 0}
            placeholder={ready
                ? 'None of your plays records a reason: Deezer and Last.fm keep neither field.'
                : placeholder}
            placeholderHeight={260}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <ReasonBars {reasons} />
        </GuideFigure>

        {#if ready && startedOnTrackdone !== null}
            <GuideNote label={noteLabel}>
                <strong>{percent(startedOnTrackdone)}</strong> of the plays started because the track
                before had finished.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('listening-places')} kicker="platform · conn_country">
        <div class="guide-prose">
            <p>Each play records the device and the country, shown here by month.</p>
        </div>

        <GuideFigure
            caption="One lane per device and per country. The darker the mark, the bigger its share of that month."
            ready={ready && months.length > 0 && deviceLanes.length + countryLanes.length > 0}
            placeholder={ready
                ? 'Your export names no device and no country: only Spotify records them.'
                : placeholder}
            placeholderHeight={300}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <div bind:clientWidth={laneWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        presenceLanesChart(data.groups, data.months, {
                            width: Math.max(560, data.width),
                        })}
                    data={{
                        width: laneWidth,
                        months,
                        groups: [
                            { title: 'Device', lanes: deviceLanes },
                            { title: 'Country', lanes: countryLanes },
                        ],
                    }}
                    share={{ name: 'devices-countries', title: 'Devices and countries, by month' }}
                />
            </div>
        </GuideFigure>

        {#if ready && (deviceLanes.length > 0 || countryLanes.length > 0)}
            <GuideNote label={noteLabel}>
                <strong>{deviceLanes.length}</strong>
                {deviceLanes.length === 1
                    ? 'kind of device'
                    : 'kinds of device'}{#if countryLanes.length > 0},
                    <strong>{countryLanes.length}</strong>
                    {countryLanes.length === 1
                        ? 'country'
                        : 'countries'}{/if}{#if home && countryLanes.length > 1}, mostly {home.label}{/if}.
            </GuideNote>
        {/if}

        <div class="guide-prose">
            <p>Times abroad stay on your browser's clock, not on the local one.</p>
        </div>
    </GuideStep>

    <GuideStep {...step('listening-flags')} kicker="shuffle · offline · incognito_mode">
        <div class="guide-prose">
            <p>Each row also has three true or false fields.</p>
        </div>

        {#if ready && flags && flags.shuffle.known > 0}
            <div class="guide-tiles" aria-label="The three flags, {noteLabel.toLowerCase()}">
                <div class="guide-tile">
                    <span class="guide-tile-value">
                        {percent(flags.shuffle.on / flags.shuffle.known)}
                    </span>
                    <span class="guide-tile-label">of plays on shuffle</span>
                    <code>shuffle</code>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{flags.offline.on.toLocaleString()}</span>
                    <span class="guide-tile-label">plays offline</span>
                    <code>offline</code>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{flags.incognito.on.toLocaleString()}</span>
                    <span class="guide-tile-label">plays in a private session</span>
                    <code>incognito_mode</code>
                </div>
            </div>
        {/if}

        <div class="guide-prose">
            <p>A private session hides plays from your followers, not from this file.</p>
        </div>
    </GuideStep>

    <GuideStep {...step('listening-rhythm')} kicker="weekday · hour · date">
        <div class="guide-prose">
            <p>Listening by weekday and hour, then by day over the years.</p>
        </div>

        <GuideFigure
            caption="One cell per hour of each weekday, across the whole export."
            ready={ready && clock.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            controls={measureToggle}
        >
            <div bind:clientWidth={clockWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        listeningClockChart(data.cells, {
                            width: Math.max(520, data.width),
                            measure: data.measure,
                        })}
                    data={{ cells: clock, width: clockWidth, measure }}
                    share={{ name: 'listening-clock', title: 'Listening by weekday and hour' }}
                />
            </div>
        </GuideFigure>

        {#if ready && peakCell}
            <GuideNote label={noteLabel}>
                Busiest hour: <strong>
                    {DAY_LABELS[peakCell.dow] ?? ''}, {String(peakCell.hour).padStart(2, '0')}:00
                </strong>, with <strong>{formatMeasure(measure, cellValue(peakCell))}</strong> in all.
            </GuideNote>
        {/if}

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it in step 3."
            ready={ready && calendar.length > 0}
            {placeholder}
            placeholderHeight={240}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <div bind:clientWidth={stripsWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        yearStripsChart(data.days, {
                            width: Math.max(560, data.width),
                            module: 'listening',
                            legend: `${measureAxisLabel(data.measure)} / day`,
                            format: (value) => formatMeasure(data.measure, value),
                            onPick: openDay,
                            selected: data.selected,
                        })}
                    data={{ days: calendar, width: stripsWidth, measure, selected: day }}
                    share={{ name: 'listening-calendar', title: 'Listening by day' }}
                />
            </div>
        </GuideFigure>

        {#if ready && streak.length > 0}
            <GuideNote label={noteLabel}>
                Longest run of days with music: <strong>{streak.length}</strong>
                {streak.length === 1 ? 'day' : 'days'}{#if streak.start}, from
                    <strong>{formatDay(streak.start)}</strong>{/if}.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('listening-artists')} kicker="master_metadata_album_artist_name">
        <div class="guide-prose">
            <p>Your most played artists, month by month.</p>
        </div>

        <GuideFigure
            caption="A running total per artist. A bar stops growing when you stop playing that artist."
            ready={ready && raceRows.length > 0}
            {placeholder}
            placeholderHeight={420}
            onSample={hasData ? undefined : loadSample}
            {sampling}
            bare
            controls={measureToggle}
        >
            <BarChartRace
                trackId="listening-artist-race"
                title="Your artists over time"
                showTitle={false}
                rows={raceRows}
                formatValue={(value) => formatMeasure(measure, value)}
                ariaLabel="Bar chart race of cumulative listening by artist"
                loadingLabel="Loading the artist race…"
                minWidth={600}
            />
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('listening-new')} kicker="first play of each track">
        <div class="guide-prose">
            <p>Each month's plays, split between new tracks and tracks heard before.</p>
        </div>

        <GuideFigure
            caption="Each column is a month. The bright top layer is the tracks first heard that month."
            ready={ready && cohorts.length > 0}
            {placeholder}
            placeholderHeight={360}
            onSample={hasData ? undefined : loadSample}
            {sampling}
        >
            <DiscoverySediment data={cohorts} />
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('listening-totals')} kicker="every row">
        <div class="guide-prose">
            <p>Spotify Wrapped covers one year. The export covers all of them.</p>
        </div>

        {#if ready && macro && summary}
            <div class="guide-tiles" aria-label="Totals, {noteLabel.toLowerCase()}">
                {#if macro.totalMinutes !== null}
                    <div class="guide-tile">
                        <span class="guide-tile-value">
                            {formatDurationLong(macro.totalMinutes)}
                        </span>
                        <span class="guide-tile-label">of listening</span>
                    </div>
                {/if}
                <div class="guide-tile">
                    <span class="guide-tile-value">{summary.plays.toLocaleString()}</span>
                    <span class="guide-tile-label">plays</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{macro.uniqueTracks.toLocaleString()}</span>
                    <span class="guide-tile-label">tracks</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{macro.uniqueArtists.toLocaleString()}</span>
                    <span class="guide-tile-label">artists</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{summary.days.toLocaleString()}</span>
                    <span class="guide-tile-label">days with music</span>
                </div>
            </div>
        {/if}

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/listening/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/listening/others')}>See Others</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .plot {
        width: 100%;
        min-height: 420px;
    }
</style>
