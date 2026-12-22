<script lang="ts">
    import { onMount, tick } from 'svelte';
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { uiStore, setListeningGuideScrollTop } from '#lib/stores/uiStore.svelte.ts';
    import { listeningMeasure } from '#lib/stores/listeningMeasure.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';
    import { trackControl } from '#lib/analytics.ts';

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
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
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
        getPlaysBySource,
        getPresenceByMonth,
        getStoredPlay,
        getStoredSpotifyRow,
        getTopTracks,
        type DayPlay,
        type ListeningSummary,
        type PlayFlags,
        type PlayLengthBin,
        type PlayReasons,
        type PresenceCell,
        type StoredPlay,
        type StoredSpotifyRow,
        type TrackCount,
    } from '#lib/data/queries/listeningGuideQueries.ts';
    import type { PlaySource } from '#lib/types/play.ts';
    import { sourceOf } from '#lib/guideSources.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';

    import { listeningClockChart } from '#lib/visualizations/d3/listeningCharts.ts';
    import {
        playLengthChart,
        presenceLanesChart,
    } from '#lib/visualizations/d3/listeningGuideCharts.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import {
        EXAMPLE_ROW,
        LISTENING_SOURCES,
        busiestLane,
        countryName,
        deezerRowListing,
        defaultPlay,
        entryFromStoredRow,
        monthsBetween,
        percent,
        playDays,
        playMarks,
        presenceLanes,
        rowListing,
        scrobbleListing,
        summarisePlayLengths,
        trackRows,
    } from '#lib/visualizations/listeningGuide.ts';
    import { pickFocusDay } from '#lib/visualizations/listeningStory.ts';
    import { longestDailyStreak } from '#lib/utils/streak.ts';
    import { formatDurationLong } from '#lib/utils/duration.ts';
    import { MEASURE_OPTIONS, formatMeasure, measureAxisLabel } from '#lib/utils/measure.ts';

    /**
     * What one service's listening export holds, told by what a reader learns
     * from it, in three parts: one row and what each of its fields says, then
     * where and when the plays happened, from one day to a week, then every
     * year at once. Spotify's streaming history records how every play went:
     * its length, why it started and stopped, shuffle, device, country.
     * Deezer's spreadsheet records that a play happened and for how long;
     * Last.fm's scrobbles only that it happened.
     *
     * Every sentence holds for any export and is rendered on the server for
     * whoever arrives from a search. The reader's own figures go inside those
     * sentences once an export is loaded, in `.guide-value`, never in a
     * sentence of their own. It describes the data and draws no conclusion
     * about the person. Each guide reads its own service's plays only.
     */
    interface Props {
        source: PlaySource;
    }

    let { source }: Props = $props();

    const about = $derived(sourceOf(LISTENING_SOURCES, source));

    const STEPS = $derived(
        [
            {
                id: 'listening-row',
                title: source === 'lastfm' ? 'One scrobble per track' : 'One row per play',
            },
            {
                id: 'listening-when',
                title: source === 'lastfm' ? 'Days and hours' : 'Where and when',
            },
            { id: 'listening-years', title: 'Every year at once' },
        ].map((step, index) => ({ ...step, number: index + 1 }))
    );

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const articleLd = $derived({
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: about.title,
        description: about.description,
        url: `${SITE_URL}/listening/guide/${source}`,
        about: { '@type': 'Thing', name: about.about },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    });

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.listening && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('listening'));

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
     * a scrobble carries no duration, so the Last.fm guide counts plays and
     * shows no toggle.
     */
    const measure = $derived<Measure>(source === 'lastfm' ? 'plays' : listeningMeasure.measure);

    function pickMeasure(key: string) {
        trackControl('listening-guide', 'measure', key);
        listeningMeasure.set(key as Measure);
    }

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<ListeningSummary | null>(null);
    /** Plays per day of the whole export, whatever the window and the measure. */
    let history = $state.raw<DailyCalendarPoint[]>([]);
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
    let tops = $state<TrackCount[]>([]);
    let counts = $state<Array<{ source: string; rows: number }>>([]);

    // One pass over a table the import has already finished building. Dropped
    // when the plays go (a removal, or another import under way) and read again
    // when they are back, since a new export changes every figure.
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
                getListeningSummary(source, range),
                getAllConnectablePoints(range, source),
                getPlayLengthBins(source, range),
                getPlayReasons(source, range),
                getPresenceByMonth(source, range),
                getPlayFlags(source, range),
                getHourWeekdayMinutes(range, source),
                getMacroStats(undefined, range, source),
                getMonthlyDiscoveryCohorts(range, source),
                getTopTracks(source, 8, range),
                getPlaysBySource(),
                getDailyListeningCalendar('plays', undefined, source),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [
                summary,
                points,
                lengths,
                reasons,
                presence,
                flags,
                clock,
                macro,
                cohorts,
                tops,
                counts,
                history,
            ] = read;
            loaded = true;
        })();
    });

    // The calendar and the race are the queries whose numbers are the measure itself.
    let measureFor: string | null = null;
    $effect(() => {
        const active = measure;
        const range = period.range;
        const wanted = `${measure}|${period.key}`;
        if (!hasData) {
            measureFor = null;
            return;
        }
        if (measureFor === wanted) return;
        measureFor = wanted;
        Promise.all([
            getDailyListeningCalendar(active, range, source),
            getTopArtistsMonthly(null, active, range, source),
        ]).then(([days, artists]) => {
            // A slower earlier measure or window must not land on top of the current one.
            if (measureFor !== wanted) return;
            calendar = days;
            raceRows = artists.map((row) => ({
                month: row.month,
                name: row.artist,
                value: row.value,
            }));
        });
    });

    /** Plays are loaded, and some of them came from this guide's service. */
    const ready = $derived(hasData && loaded && (summary?.plays ?? 0) > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData || !loaded);
    /** Plays are loaded, but none from this guide's service. */
    const otherServices = $derived(hasData && loaded && history.length === 0);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : otherServices
              ? `Drawn once ${about.label} plays are loaded: the ones here come from another service.`
              : loaded && !ready
                ? 'Nothing in the period picked above.'
                : 'Reading your export…'
    );
    /** The sample is Spotify's: offered on that guide alone. */
    const sampleOffer = $derived(hasData || source !== 'spotify' ? undefined : loadSample);
    /** What one row is called. */
    const playWord = $derived(source === 'lastfm' ? 'scrobble' : 'play');

    /** One guide per service, each with its plays that are loaded. */
    const pickerOptions = $derived<SourceOption[]>(
        LISTENING_SOURCES.map((option) => ({
            id: option.id,
            label: option.label,
            href: resolve('/listening/guide/[source]', { source: option.id }),
            count: hasData ? (counts.find((entry) => entry.source === option.id)?.rows ?? 0) : 0,
        }))
    );
    /** The other services whose plays are loaded. */
    const elsewhere = $derived(
        pickerOptions.filter((option) => option.id !== source && (option.count ?? 0) > 0)
    );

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
        getDayPlays(source, current).then((rows) => {
            if (playsFor !== current) return;
            dayPlays = rows;
            const opening = defaultPlay(rows);
            selectedIndex = opening ? rows.indexOf(opening) : null;
        });
    });

    const marks = $derived(playMarks(dayPlays));

    let storedRow = $state<StoredSpotifyRow | null>(null);
    let storedPlay = $state<StoredPlay | null>(null);
    let rowFor: string | null = null;
    $effect(() => {
        const playedAt = selectedPlay;
        if (!playedAt) {
            rowFor = null;
            storedRow = null;
            storedPlay = null;
            return;
        }
        if (playedAt === rowFor) return;
        rowFor = playedAt;
        if (source === 'spotify') {
            getStoredSpotifyRow(playedAt).then((row) => {
                if (rowFor === playedAt) storedRow = row;
            });
        } else {
            getStoredPlay(source, playedAt).then((row) => {
                if (rowFor === playedAt) storedPlay = row;
            });
        }
    });

    const ownRow = $derived(ready && (source === 'spotify' ? storedRow : storedPlay) !== null);
    const rowLines = $derived.by(() => {
        if (source === 'deezer') return deezerRowListing(ownRow ? storedPlay : null);
        if (source === 'lastfm') return scrobbleListing(ownRow ? storedPlay : null);
        return ownRow && storedRow
            ? rowListing(entryFromStoredRow(storedRow), formatMoment(storedRow.playedAt))
            : rowListing(EXAMPLE_ROW);
    });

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

    /** The artist with the most over the whole history, as the race adds it up. */
    const topArtist = $derived.by(() => {
        const totals = new Map<string, number>();
        for (const row of raceRows) totals.set(row.name, (totals.get(row.name) ?? 0) + row.value);
        let best: { name: string; value: number } | null = null;
        for (const [name, value] of totals) if (!best || value > best.value) best = { name, value };
        return best;
    });

    /** Days from the first play's to the last's, both counted. */
    const spanDays = $derived(
        summary?.firstDate && summary.lastDate
            ? Math.round(
                  (Date.parse(summary.lastDate) - Date.parse(summary.firstDate)) / 86_400_000
              ) + 1
            : 0
    );
    const emptyDays = $derived(summary ? Math.max(0, spanDays - summary.days) : 0);
    /** The years the export covers, whatever the window: that is about the file. */
    const years = $derived(
        history.length > 0
            ? Number(history[history.length - 1].date.slice(0, 4)) -
                  Number(history[0].date.slice(0, 4)) +
                  1
            : 0
    );
    /** Years between the first and the last with no play at all: Deezer's history has holes. */
    const silentYears = $derived(
        Math.max(0, years - new Set(history.map((entry) => entry.date.slice(0, 4))).size)
    );
    const topDevice = $derived(busiestLane(deviceLanes));

    const noun = (count: number, one: string, many: string) => (count === 1 ? one : many);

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

<Seo title={about.seoTitle} description={about.description} jsonLd={articleLd} />

{#snippet sourcePicker()}
    <GuideSourcePicker options={pickerOptions} current={source} label="Guides by service" />
{/snippet}

{#snippet listened()}
    <GuideValue value={blank ? null : formatDurationLong(macro?.totalMinutes ?? 0)} /> of listening
{/snippet}

{#snippet measureToggle()}
    {#if source !== 'lastfm' && listeningMeasure.selectable}
        <MeasureToggle
            options={MEASURE_OPTIONS}
            label="Count"
            value={measure}
            onChange={pickMeasure}
        />
    {/if}
{/snippet}

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Listening guide" {source} picker={sourcePicker} title={about.title}>
        {#snippet lede()}
            <p>
                {#if source === 'deezer'}
                    Deezer’s personal data export is a spreadsheet: a sheet for each kind of data
                    about you, and on one of them a row for every play, with the song, how long you
                    listened, the device and the IP address.
                {:else if source === 'lastfm'}
                    Last.fm keeps a scrobble for every track your players report to it, whatever
                    played it: the artist, the album, the title and the time.
                {:else}
                    Your Spotify streaming history lists every play since you opened your account:
                    when, on which device, from which country, how long it lasted and why it
                    stopped.
                {/if}
                {#if otherServices}
                    None of the plays loaded comes from {about.label}, so the figures here stay
                    empty{#if elsewhere.length > 0}: yours are in the guide for {#each elsewhere as other, index (other.id)}{index ===
                            0
                                ? ''
                                : ' and '}<a href={other.href}>{other.label}</a>{/each}{:else}: the
                        Explorer draws them all{/if}.
                {/if}
                Let's explore what's in it.
            </p>
        {/snippet}
        {#if !otherServices}
            <GuidePeriodPicker
                {period}
                days={history}
                unit={{ one: playWord, many: `${playWord}s` }}
                sample={sample ? 'an invented history' : undefined}
                detail={blank
                    ? source !== 'lastfm'
                        ? listened
                        : undefined
                    : macro && macro.totalMinutes !== null
                      ? listened
                      : undefined}
                trackId="listening-guide"
            />
        {/if}
    </GuideHero>

    <GuideStep {...step('listening-row')}>
        {#if source === 'deezer'}
            <div class="guide-prose">
                <p>
                    The export is one <code>.xlsx</code> workbook. Favourites, playlists and
                    settings each have a sheet; the plays are on <code>10_listeningHistory</code>,
                    one row each{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.plays.toLocaleString()} /> here{/if}.
                    A row looks like this:
                </p>
            </div>

            <JsonListing
                lines={rowLines}
                syntax="sqlite"
                label={ownRow ? 'The play you picked, as the sheet records it' : 'An example play'}
            />

            <div class="guide-prose">
                <p>
                    {ownRow
                        ? 'This one is the play picked in the day further down.'
                        : 'This one is invented.'} The ISRC is the code of the recording, the same on
                    every service and different for each recording of a song: a live version has its own{#if blank || (ready && summary!.isrcs > 0)},
                        and there are
                        <GuideValue value={blank ? null : summary!.isrcs.toLocaleString()} /> different
                        recordings here{/if}.
                </p>
                <p>
                    Deezer records no skips, but a skip is a short <code>
                        Listening Time
                    </code>{#if blank || (ready && lengthSummary.plays > 0)}:
                        <GuideValue value={blank ? null : percent(lengthSummary.shortShare)} /> of the
                        plays here last under 30 seconds{/if}.
                    {#if blank || (ready && summary!.unknownLength > 0)}
                        For
                        <GuideValue
                            value={blank ? null : summary!.unknownLength.toLocaleString()}
                        />
                        {noun(blank ? 2 : summary!.unknownLength, 'play', 'plays')}, Deezer wrote
                        −1: it did not record the length.
                    {/if}
                </p>
            </div>

            <GuideFigure
                caption="Every play by how long it lasted, in five-second bars. The last bar holds everything over ten minutes."
                ready={ready && lengthSummary.plays > 0}
                {placeholder}
                placeholderHeight={300}
                onSample={sampleOffer}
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
        {:else if source === 'lastfm'}
            <div class="guide-prose">
                <p>
                    Last.fm has no export of its own. The file comes from a community tool that
                    pages through Last.fm’s public API, 200 scrobbles at a time, and saves them as
                    JSON{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.plays.toLocaleString()} /> scrobbles
                        here{/if}. A scrobble looks like this:
                </p>
            </div>

            <JsonListing
                lines={rowLines}
                label={ownRow
                    ? 'The scrobble you picked, as the file records it'
                    : 'An example scrobble'}
            />

            <div class="guide-prose">
                <p>
                    {ownRow
                        ? 'This one is the scrobble picked in the day further down.'
                        : 'This one is invented.'} Nothing in it says which player sent it, or how long
                    the track played. A player sends a scrobble once a track has played for half its length
                    or four minutes, whichever comes first, as long as the track lasts over 30 seconds.
                    So nothing here is a skip, and this guide counts scrobbles, not minutes{#if blank || (ready && tops.length > 0)}.
                        The track scrobbled most is
                        <GuideValue
                            value={blank ? null : tops[0].track}
                        />{#if blank || tops[0].artist}, by <GuideValue
                                value={blank ? null : tops[0].artist}
                            />{/if},
                        <GuideValue value={blank ? null : tops[0].plays.toLocaleString()} /> times{/if}.
                </p>
            </div>

            <GuideFigure
                caption="The tracks scrobbled most."
                ready={ready && tops.length > 0}
                {placeholder}
                placeholderHeight={300}
                onSample={sampleOffer}
                {sampling}
            >
                <RankedBars rows={trackRows(tops)} label="Tracks by scrobbles" verbatim />
            </GuideFigure>
        {:else}
            <div class="guide-prose">
                <p>
                    The extended streaming history is a zip of JSON files, a few years each, with
                    one row per play{#if blank || ready}:
                        <GuideValue value={blank ? null : summary!.plays.toLocaleString()} /> here{/if}.
                    Spotify sends it on request, apart from the basic account data, which only
                    covers the last year. A row looks like this:
                </p>
            </div>

            <JsonListing
                lines={rowLines}
                label={ownRow ? 'The play you picked, as the export records it' : 'An example play'}
            />

            <div class="guide-prose">
                <p>
                    {ownRow
                        ? 'This one is the play picked in the day further down.'
                        : 'This one is invented.'} A row is written when the play ends:
                    <code>ts</code> is that moment, in UTC, and <code>ms_played</code> how long the
                    play lasted, so it began at <code>ts</code> minus <code>ms_played</code>. The
                    export lists every play, even one a second long, while Spotify itself counts a
                    stream only after 30 seconds. Plays left of the line stopped before that{#if blank || (ready && lengthSummary.plays > 0)}:
                        <GuideValue value={blank ? null : percent(lengthSummary.shortShare)} /> of the
                        plays here,
                        <GuideValue value={blank ? null : lengthSummary.short.toLocaleString()} /> in
                        all{/if}.
                </p>
            </div>

            <GuideFigure
                caption="Every play by how long it lasted, in five-second bars. The last bar holds everything over ten minutes."
                {ready}
                {placeholder}
                placeholderHeight={300}
                onSample={sampleOffer}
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

            <div class="guide-prose">
                <p>
                    Why a play stopped is in the row too, in <code>reason_end</code>: the track
                    finished, you skipped forward or back, playback was stopped, and a few rarer
                    codes. Beside it, <code>reason_start</code> has why the play began{#if blank || (ready && startedOnTrackdone !== null)}:
                        <GuideValue value={blank ? null : percent(startedOnTrackdone!)} /> of the plays
                        here started because the track before had finished{/if}.
                </p>
            </div>

            <GuideFigure
                caption="Share of plays by starting reason, left, and stopping reason, right."
                ready={ready && reasons.start.length + reasons.end.length > 0}
                placeholder={ready ? 'None of your plays records a reason.' : placeholder}
                placeholderHeight={260}
                onSample={sampleOffer}
                {sampling}
            >
                <ReasonBars {reasons} />
            </GuideFigure>

            <div class="guide-prose">
                <p>
                    The row ends with three yes-or-no fields, <code>shuffle</code>,
                    <code>offline</code> and
                    <code>
                        incognito_mode
                    </code>{#if blank || (ready && flags && flags!.shuffle.known > 0)}:
                        <GuideValue
                            value={blank ? null : percent(flags!.shuffle.on / flags!.shuffle.known)}
                        />
                        of the plays here were on shuffle,
                        <GuideValue value={blank ? null : flags!.offline.on.toLocaleString()} /> offline
                        and
                        <GuideValue value={blank ? null : flags!.incognito.on.toLocaleString()} /> in
                        a private session{/if}. A private session hides plays from your followers,
                    not from this file.
                </p>
            </div>
        {/if}
    </GuideStep>

    <GuideStep {...step('listening-when')}>
        {#if source === 'spotify'}
            <div class="guide-prose">
                <p>
                    The row also names the device, in <code>platform</code>, and the country it
                    connected from, in
                    <code>conn_country</code>{#if blank || (ready && deviceLanes.length > 0)}:
                        <GuideValue value={blank ? null : String(deviceLanes.length)} />
                        {noun(blank ? 2 : deviceLanes.length, 'kind of device', 'kinds of device')} here{#if blank || countryLanes.length > 0},
                            <GuideValue value={blank ? null : String(countryLanes.length)} />
                            {noun(
                                blank ? 2 : countryLanes.length,
                                'country',
                                'countries'
                            )}{#if blank || (home && countryLanes.length > 1)}, mostly <GuideValue
                                    value={blank ? null : home!.label}
                                />{/if}{/if}{/if}. Month by month, a new phone or a stay abroad adds
                    a lane.
                </p>
            </div>

            <GuideFigure
                caption="One lane per device and per country. The darker the mark, the bigger its share of that month."
                ready={ready && months.length > 0 && deviceLanes.length + countryLanes.length > 0}
                placeholder={ready ? 'Your export names no device and no country.' : placeholder}
                placeholderHeight={300}
                onSample={sampleOffer}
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
                        share={{
                            name: 'devices-countries',
                            title: 'Devices and countries, by month',
                        }}
                    />
                </div>
            </GuideFigure>
        {:else if source === 'deezer'}
            <div class="guide-prose">
                <p>
                    Each row names the app and the device, in <code>Platform Name</code> and
                    <code>Platform Model</code>{#if blank || (ready && deviceLanes.length > 0)}:
                        <GuideValue value={blank ? null : String(deviceLanes.length)} />
                        {noun(blank ? 2 : deviceLanes.length, 'kind of device', 'kinds of device')}
                        here{#if blank || (topDevice && deviceLanes.length > 1)}, mostly <GuideValue
                                value={blank ? null : topDevice!.label}
                            />{/if}{/if}. Month by month, a new phone adds a lane. There is no
                    country, only the IP address.
                </p>
            </div>

            <GuideFigure
                caption="One lane per kind of device. The darker the mark, the bigger its share of that month."
                ready={ready && months.length > 0 && deviceLanes.length > 0}
                placeholder={ready ? 'Your export names no device.' : placeholder}
                placeholderHeight={220}
                onSample={sampleOffer}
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
                            groups: [{ title: 'Device', lanes: deviceLanes }],
                        }}
                        share={{ name: 'devices', title: 'Devices, by month' }}
                    />
                </div>
            </GuideFigure>
        {/if}

        <div class="guide-prose">
            <p>
                {#if source === 'deezer'}
                    The <code>Date</code> column has no time zone either, so its times are read as written.
                    They are enough to lay out a day play by play
                {:else if source === 'lastfm'}
                    Each scrobble has the moment its track started, in <code>date.uts</code>:
                    seconds since 1 January 1970, in UTC, shown here on this browser’s clock. So a
                    day can be laid out scrobble by scrobble
                {:else}
                    The country matters for the clock: <code>ts</code> is in UTC, and here it is shown
                    on this browser’s clock, so a song played one evening abroad can be shown in the middle
                    of the night. With that in mind, a day can be laid out play by play from each play’s
                    start
                {/if}{#if blank || (ready && day && dayPlays.length > 0)}:
                    <GuideValue value={blank ? null : dayPlays.length.toLocaleString()} />
                    {noun(blank ? 2 : dayPlays.length, playWord, `${playWord}s`)} on the day shown{/if}.
                Every day added together, by weekday and hour, gives a week{#if blank || (ready && peakCell)}:
                    you listen most on
                    <GuideValue value={blank ? null : `${DAY_LABELS[peakCell!.dow] ?? ''}s`} /> around
                    <GuideValue
                        value={blank ? null : `${String(peakCell!.hour).padStart(2, '0')}:00`}
                    />{/if}.
            </p>
        </div>

        <div class="guide-anchor" id="listening-day">
            <GuideFigure
                caption={source === 'lastfm'
                    ? 'One tick per scrobble, which has no length. Click one to show it at the top.'
                    : source === 'deezer'
                      ? 'Each bar is as long as the play lasted. Click a play to show its row at the top.'
                      : 'Each bar is as long as the play lasted; pale bars are skips. Click a play to show its row at the top.'}
                ready={ready && day !== null}
                {placeholder}
                placeholderHeight={150}
                onSample={sampleOffer}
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
        </div>

        <GuideFigure
            caption="One cell per hour of each weekday, over {period.label}."
            ready={ready && clock.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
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
    </GuideStep>

    <GuideStep {...step('listening-years')}>
        <div class="guide-prose">
            <p>
                {#if source === 'deezer'}
                    Deezer’s history is partial, and whole years can be missing{#if blank || (ready && years > 1)}:
                        {#if blank || silentYears > 0}<GuideValue
                                value={blank ? null : silentYears.toLocaleString()}
                            />
                            of the <GuideValue value={blank ? null : String(years)} /> years here have
                            no play{:else}here, each of the <GuideValue value={String(years)} /> years
                            has some{/if}{/if}.
                {:else if source === 'lastfm'}
                    Last.fm keeps every scrobble since your first player was connected{#if blank || (ready && years > 1)}:
                        <GuideValue value={blank ? null : String(years)} /> years here{/if}.
                {:else}
                    Spotify Wrapped covers one year. The export covers all of them{#if blank || (ready && years > 1)}:
                        <GuideValue value={blank ? null : String(years)} /> here{/if}.
                {/if}
                {#if blank || (ready && topArtist)}
                    Over {period.range ? period.label : 'the whole history'},
                    <GuideValue value={blank ? null : topArtist!.name} /> comes first, with
                    <GuideValue value={blank ? null : formatMeasure(measure, topArtist!.value)} />,
                    and the race below shows, month by month, who was ahead when.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="A running total per artist, month by month. A bar stops growing when you stop playing that artist."
            ready={ready && raceRows.length > 0}
            {placeholder}
            placeholderHeight={420}
            onSample={sampleOffer}
            {sampling}
            bare
            controls={measureToggle}
        >
            <BarChartRace
                trackId="listening-artist-race"
                title="Artists over time"
                showTitle={false}
                rows={raceRows}
                formatValue={(value) => formatMeasure(measure, value)}
                ariaLabel="Bar chart race of cumulative listening by artist"
                loadingLabel="Loading the artist race…"
                minWidth={600}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A track is new the month of its first play, and heard before after that{#if blank || (ready && macro)}:
                    <GuideValue value={blank ? null : macro!.uniqueTracks.toLocaleString()} /> different
                    tracks here, by
                    <GuideValue value={blank ? null : macro!.uniqueArtists.toLocaleString()} />
                    {noun(blank ? 2 : macro!.uniqueArtists, 'artist', 'artists')}{/if}. So every
                month of the history is part new music, part old.
            </p>
        </div>

        <GuideFigure
            caption="Each column is a month. The bright top layer is the tracks first heard that month."
            ready={ready && cohorts.length > 0}
            {placeholder}
            placeholderHeight={360}
            onSample={sampleOffer}
            {sampling}
        >
            <DiscoverySediment data={cohorts} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Last, every {playWord} at once: one dot each, by date and time of day, then one row of
                days per year.
                {#if blank || (ready && streak!.length > 1)}
                    The longest run of days with music lasts
                    <GuideValue value={blank ? null : streak!.length.toLocaleString()} />
                    days{#if blank || streak!.start}, from <GuideValue
                            value={blank ? null : formatDay(streak!.start!)}
                        />{/if}{#if blank || emptyDays > 0}, and <GuideValue
                            value={blank ? null : emptyDays.toLocaleString()}
                        />
                        of the
                        <GuideValue value={blank ? null : spanDays.toLocaleString()} /> days from the
                        first {playWord} to the last {noun(blank ? 2 : emptyDays, 'has', 'have')} none{/if}.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One dot per {playWord}, by date and time of day. Hover a dot to see the track; click it to open its day above."
            ready={ready && points.length > 0}
            {placeholder}
            placeholderHeight={480}
            onSample={sampleOffer}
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

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={ready && calendar.length > 0}
            {placeholder}
            placeholderHeight={240}
            onSample={sampleOffer}
            {sampling}
            controls={measureToggle}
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
