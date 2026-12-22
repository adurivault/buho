<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuidePeriodPicker from '#lib/components/guide/GuidePeriodPicker.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import ConstellationChart from '#lib/components/visualizations/ConstellationChart.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';

    import {
        getActivityDays,
        getActivityPoints,
        getActivitySummary,
        getDayEntries,
        getLocationSources,
        getOldestEntry,
        getPlacedSpots,
        getSearchDays,
        getSearchNames,
        getWeekHours,
        getYouTubeNames,
        type ActivityDay,
        type ActivityPoint,
        type ActivitySummary,
        type DayEntry,
        type NamedCount,
        type OldestEntry,
        type PlacedSpot,
        type SearchNames,
        type WeekHourCount,
        type YouTubeNames,
    } from '#lib/data/queries/activityGuideQueries.ts';
    import { serviceLabel } from '#lib/data/queries/activityQueries.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import {
        WEEKDAY_NAMES,
        hourLabel,
        peakCell,
        weekHourChart,
    } from '#lib/visualizations/d3/weekHour.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import {
        busiestDay,
        countRows,
        dailyEntries,
        entryMarks,
        entryTitle,
        focusDay,
        searchListing,
        serviceChoices,
        videoListing,
    } from '#lib/visualizations/activityGuide.ts';

    /**
     * What a Google My Activity export lists, told by what a reader learns
     * from it, in three parts: one entry and what comes with it, the
     * approximate location among them; the searches kept as typed and the
     * videos without durations; then one day, a week, and how far back it all
     * goes.
     *
     * Every sentence holds for any export and is rendered on the server for
     * whoever arrives from a search. The reader's own figures go inside those
     * sentences once an export is loaded, in `.guide-value`, never in a
     * sentence of their own. It describes the data and draws no conclusion
     * about the person.
     */

    const STEPS = [
        { id: 'activity-entry', title: 'One entry' },
        { id: 'activity-searches', title: 'Searches and videos' },
        { id: 'activity-days', title: 'From one day to years' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Inside a Google My Activity export';
    const DESCRIPTION =
        'What a Google My Activity export lists: searches as typed, YouTube videos with their channels, Maps lookups, sometimes an approximate location, and never a duration.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/activity/guide`,
        about: { '@type': 'Thing', name: 'Google My Activity export' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    const searchLines = searchListing();
    const videoLines = videoListing();

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.activity && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('activity'));

    let sampling = $state(false);

    async function loadSample() {
        sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo('activity');
        } finally {
            sampling = false;
        }
    }

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<ActivitySummary | null>(null);
    /** Every day of the export; `days` are the ones in the window. */
    let history = $state.raw<ActivityDay[]>([]);
    const amounts = $derived(history.map((day) => ({ date: day.date, value: day.entries })));
    const days = $derived(period.within(history));
    let points = $state.raw<ActivityPoint[]>([]);
    let youtube = $state<YouTubeNames | null>(null);
    let search = $state<SearchNames | null>(null);
    let locations = $state<NamedCount[]>([]);
    let spots = $state.raw<PlacedSpot[]>([]);
    let oldest = $state<OldestEntry | null>(null);

    // One pass over a table the import has already finished building, read
    // again when the entries go and come back.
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
                getActivitySummary(range),
                getActivityDays(),
                getActivityPoints(range),
                getYouTubeNames(undefined, range),
                getSearchNames(undefined, range),
                getLocationSources(range),
                getPlacedSpots(undefined, range),
                getOldestEntry(),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [summary, history, points, youtube, search, locations, spots, oldest] = read;
            loaded = true;
        })();
    });

    const ready = $derived(hasData && loaded && (summary?.entries ?? 0) > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData || !loaded);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : loaded && !ready
              ? 'Nothing in the period picked above.'
              : 'Reading your export…'
    );
    const sampleOffer = $derived(hasData ? undefined : loadSample);

    const noun = (count: number, one: string, many: string) => (count === 1 ? one : many);

    /* --- what the prose quotes -------------------------------------------------- */

    const located = $derived(summary?.located ?? 0);
    const topSource = $derived(
        locations[0] && locations[0].name !== 'Not said' ? locations[0].name : null
    );
    const topSearch = $derived(search?.searches[0] ?? null);
    const topSite = $derived(search?.sites[0] ?? null);
    const topChannel = $derived(youtube?.channels[0] ?? null);
    const mostWatched = $derived(youtube?.replays[0] ?? null);
    const busiest = $derived(busiestDay(days));
    const emptyDays = $derived(summary ? Math.max(0, summary.spanDays - summary.days) : 0);
    const spanText = $derived((summary?.spanDays ?? 0).toLocaleString());
    const daysText = $derived((summary?.days ?? 0).toLocaleString());
    const emptyText = $derived(emptyDays.toLocaleString());

    /* --- one word, over the years ------------------------------------------- */

    let word = $state('');
    let searchDays = $state.raw<ActivityDay[]>([]);
    /** The word the strips were drawn for, once its days are in. */
    let searchedWord = $state<string | null>(null);
    let wordFor: string | null = null;
    $effect(() => {
        const range = period.range;
        const current = ready ? word.trim() : null;
        const wanted = `${period.key}|${current}`;
        if (current === null) {
            wordFor = null;
            searchedWord = null;
            searchDays = [];
            return;
        }
        if (wanted === wordFor) return;
        const timer = setTimeout(
            () => {
                wordFor = wanted;
                getSearchDays(current, range).then((rows) => {
                    if (wordFor !== wanted) return;
                    searchDays = rows;
                    searchedWord = current;
                });
            },
            current === '' ? 0 : 200
        );
        return () => clearTimeout(timer);
    });
    const matches = $derived(searchDays.reduce((sum, day) => sum + day.entries, 0));

    /* --- one day ------------------------------------------------------------- */

    const dayList = $derived(days.map((day) => day.date));
    let picked = $state<string | null>(null);
    const day = $derived(picked && dayList.includes(picked) ? picked : focusDay(days));

    function openDay(date: string) {
        picked = date;
        document.getElementById('activity-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayEntries = $state.raw<DayEntry[]>([]);
    let entriesFor: string | null = null;
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            entriesFor = null;
            dayEntries = [];
            return;
        }
        if (current === entriesFor) return;
        entriesFor = current;
        getDayEntries(current).then((rows) => {
            if (entriesFor === current) dayEntries = rows;
        });
    });

    const marks = $derived(entryMarks(dayEntries));

    /* --- every week, one service or all ------------------------------------------ */

    const choices = $derived(serviceChoices(summary?.services ?? []));
    let weekService = $state('all');
    let weekCells = $state.raw<WeekHourCount[]>([]);
    /** The busiest hour of the week, for the service picked. */
    const weekPeak = $derived(
        peakCell(weekCells.map((cell) => ({ dow: cell.dow, hour: cell.hour, value: cell.entries })))
    );
    let weekFor: string | null = null;
    $effect(() => {
        const range = period.range;
        const current = ready ? weekService : null;
        const wanted = `${period.key}|${current}`;
        if (current === null) {
            weekFor = null;
            weekCells = [];
            return;
        }
        if (wanted === weekFor) return;
        weekFor = wanted;
        getWeekHours(current === 'all' ? null : current, range).then((cells) => {
            if (weekFor === wanted) weekCells = cells;
        });
    });

    /* --- every entry ----------------------------------------------------------- */

    const matchedColor = $derived.by(() => {
        void themeStore.theme;
        return peakColor('activity');
    });

    let plotWidth = $state(0);
    const plotHeight = $derived(Math.round(Math.min(640, Math.max(420, plotWidth * 0.6))));

    function entryTooltip(meta: Record<string, unknown>) {
        const at = typeof meta.at === 'string' ? meta.at : '';
        return {
            title: serviceLabel(String(meta.service ?? '')),
            lines: [
                entryTitle(String(meta.action ?? ''), String(meta.label ?? '')),
                `${formatDay(at.slice(0, 10))}, ${at.slice(11, 16)}`,
            ],
            hint: 'Click to open this day',
        };
    }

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

    let searchStripsWidth = $state(0);
    let weekWidth = $state(0);
    let stripsWidth = $state(0);
</script>

<Seo
    title="Google My Activity export, explained entry by entry — Buho"
    description={DESCRIPTION}
    jsonLd={articleLd}
/>

{#snippet wordControl()}
    <label class="word">
        <span>Word</span>
        <input
            type="search"
            placeholder="pizza, flight, weather…"
            aria-label="Keep the searches containing a word"
            bind:value={word}
        />
    </label>
    {#if searchedWord}
        <span class="word-count">
            <span class="guide-value">{matches.toLocaleString()}</span>
            {noun(matches, 'search', 'searches')} with “{searchedWord}”
        </span>
    {/if}
{/snippet}

{#snippet serviceToggle()}
    <MeasureToggle
        label="Service"
        options={choices}
        value={weekService}
        onChange={(key) => (weekService = key)}
    />
{/snippet}

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Google activity guide" source="google-activity" title={TITLE}>
        {#snippet lede()}
            <p>
                Google My Activity is a list of almost everything you did on Google's services:
                searches, YouTube videos, places looked up on Maps, sometimes with your approximate
                location. One thing is missing: how long anything lasted. Let's explore what's in
                it.
            </p>
        {/snippet}
        <GuidePeriodPicker
            {period}
            days={amounts}
            unit={{ one: 'entry', many: 'entries' }}
            sample={sample ? 'an invented export' : undefined}
            trackId="activity-guide"
        >
            {#snippet detail()}
                from <GuideValue
                    value={blank ? null : (summary?.services.length ?? 0).toLocaleString()}
                />
                {noun(blank ? 2 : (summary?.services.length ?? 0), 'service', 'services')}
            {/snippet}
        </GuidePeriodPicker>
    </GuideHero>

    <GuideStep {...step('activity-entry')}>
        <div class="guide-prose">
            <p>
                The export is a folder per service, Search, YouTube, Maps and the others, each with
                a file called <code>My Activity.json</code>. Every entry in it is one thing you did:
                a search, a video, a place looked up. A search looks like this:
            </p>
        </div>

        <JsonListing lines={searchLines} label="A search in a My Activity file" />

        <div class="guide-prose">
            <p>
                Besides the words and the time, there’s the account setting the entry was saved
                under, and sometimes a location. That location isn’t the place you searched for:
                it’s Google’s estimate of where you were, an area rather than an address, with its
                source, such as your device{#if blank || (ready && summary && located > 0)}. Here, <GuideValue
                        value={blank ? null : percent(located / summary!.entries)}
                    /> of the entries have one{#if blank || topSource}, most often “<GuideValue
                            value={blank ? null : topSource}
                        />”{/if}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every area Google estimated, merged within about a hundred metres."
            ready={ready && spots.length > 0}
            placeholder={ready ? 'No entry in this export has a location.' : placeholder}
            placeholderHeight={360}
            onSample={sampleOffer}
            {sampling}
            bare
        >
            <DayPointsMap
                points={spots}
                active={null}
                joined={false}
                module="activity"
                label="The locations Google estimated, on a map"
            />
        </GuideFigure>

        {#if ready && locations.length > 1}
            <section class="sources" aria-label="Sources">
                <h3>Sources</h3>
                <RankedBars rows={countRows(locations)} label="Located entries by source" />
            </section>
        {/if}
    </GuideStep>

    <GuideStep {...step('activity-searches')}>
        <div class="guide-prose">
            <p>
                Every search is listed exactly as typed{#if blank || (ready && search && search!.made > 0)}:
                    <GuideValue value={blank ? null : search!.made.toLocaleString()} /> here,
                    <GuideValue value={blank ? null : search!.distinct.toLocaleString()} /> of them different{/if}.
                {#if blank || (ready && topSearch && topSearch!.entries > 1)}
                    The most frequent is “<GuideValue value={blank ? null : topSearch!.name} />”,
                    <GuideValue value={blank ? null : topSearch!.entries.toLocaleString()} />
                    times.
                {/if}
                When you clicked a result, there’s also a “Visited” entry with the site’s address{#if blank || (ready && topSite)}:
                    the most visited here is
                    <GuideValue value={blank ? null : topSite!.name} />,
                    <GuideValue value={blank ? null : topSite!.entries.toLocaleString()} />
                    {noun(blank ? 2 : topSite!.entries, 'visit', 'visits')}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The searches made most often, word for word, and the sites reached most often from a result."
            ready={ready && search !== null && search.made + search.siteCount > 0}
            placeholder={ready ? 'No search and no site in this export.' : placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
        >
            {#if search}
                <div class="columns">
                    <section aria-label="Searched most often">
                        <h3>Searched most often</h3>
                        <RankedBars
                            rows={countRows(search.searches)}
                            label="Searched most often"
                            verbatim
                            empty="No search in this export."
                        />
                    </section>
                    <section aria-label="Sites">
                        <h3>Sites</h3>
                        <RankedBars
                            rows={countRows(search.sites)}
                            label="Sites"
                            verbatim
                            empty="No result followed to a site outside Google."
                        />
                    </section>
                </div>
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Kept as typed, the searches can be followed one word at a time, over all the years
                at once. The word is matched as written, typos included: “wether” is not “weather”.
            </p>
        </div>

        <GuideFigure
            caption="Searches per day, one row per year. Type a word to keep the searches that contain it; click a day to open it further down."
            ready={ready && (search?.made ?? 0) > 0}
            placeholder={ready ? 'No search in this export.' : placeholder}
            placeholderHeight={260}
            onSample={sampleOffer}
            {sampling}
            controls={wordControl}
        >
            <div bind:clientWidth={searchStripsWidth}>
                {#if searchDays.length > 0}
                    <ChartFrame
                        chartFn={(data) =>
                            yearStripsChart(data.days, {
                                width: Math.max(560, data.width),
                                module: 'activity',
                                legend: 'Searches / day',
                                format: (value) => value.toLocaleString(),
                                onPick: openDay,
                                selected: data.selected,
                            })}
                        data={{
                            days: dailyEntries(searchDays),
                            width: searchStripsWidth,
                            selected: day,
                        }}
                        share={{
                            name: 'activity-searches-per-day',
                            title: 'Google searches per day',
                        }}
                    />
                {:else if searchedWord}
                    <p class="empty">No search contains “{searchedWord}”.</p>
                {/if}
            </div>
        </GuideFigure>

        <div class="guide-prose">
            <p>
                YouTube is in the same list. Every video watched is an entry, with its channel{#if blank || (ready && youtube && youtube!.watched > 0)}:
                    <GuideValue value={blank ? null : youtube!.watched.toLocaleString()} /> here,
                    <GuideValue value={blank ? null : youtube!.videos.toLocaleString()} />
                    different{#if blank || topChannel}, most often from
                        <GuideValue value={blank ? null : topChannel!.name} />{/if}{/if}. Watch one
                three times, get three entries{#if blank || (ready && mostWatched)}: “<GuideValue
                        value={blank ? null : mostWatched!.name}
                    />” has
                    <GuideValue
                        value={blank ? null : mostWatched!.entries.toLocaleString()}
                    />{/if}.
            </p>
        </div>

        <JsonListing lines={videoLines} label="A video in a My Activity file" />

        <div class="guide-prose">
            <p>
                There’s no duration: a video closed after the intro counts the same as one watched
                to the end. Ads are in the list too, tagged <code>
                    From Google Ads
                </code>{#if blank || (ready && youtube && youtube!.ads > 0)}:
                    <GuideValue value={blank ? null : youtube!.ads.toLocaleString()} /> here{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The channels with the most videos watched, and the videos watched the most times. Ads left out."
            ready={ready && youtube !== null && youtube.watched > 0}
            placeholder={ready ? 'No YouTube video in this export.' : placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
        >
            {#if youtube}
                <div class="columns">
                    <section aria-label="Channels">
                        <h3>Channels</h3>
                        <RankedBars rows={countRows(youtube.channels)} label="Channels" verbatim />
                    </section>
                    <section aria-label="Watched again">
                        <h3>Watched again</h3>
                        <RankedBars
                            rows={countRows(youtube.replays)}
                            label="Watched again"
                            verbatim
                            empty="No video watched twice."
                        />
                    </section>
                </div>
            {/if}
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('activity-days')}>
        <div class="guide-prose">
            <p>
                Every entry has its time in UTC, with no word of the time zone you were in. Here the
                times are shown in this browser’s time zone, so a search made one evening abroad can
                be shown in the middle of the night. With that in mind, a day can be laid out entry
                by entry{#if blank || (ready && day && dayEntries.length > 0)}:
                    <GuideValue value={blank ? null : dayEntries.length.toLocaleString()} />
                    {noun(blank ? 2 : dayEntries.length, 'entry', 'entries')} on the day shown{/if}.
                Every day added together, by weekday and hour, gives a week{#if blank || (ready && weekPeak)}:
                    the most entries are on
                    <GuideValue value={blank ? null : `${WEEKDAY_NAMES[weekPeak!.dow]}s`} /> around
                    <GuideValue value={blank ? null : hourLabel(weekPeak!.hour)} />{/if}.
            </p>
        </div>

        <div class="guide-anchor" id="activity-day">
            <GuideFigure
                caption="One tick per entry; ads are pale. Hover or tap one to read it."
                ready={ready && day !== null}
                {placeholder}
                placeholderHeight={150}
                onSample={sampleOffer}
                {sampling}
                bare
            >
                {#if day}
                    <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                    <DayLine {marks} label="Every entry of {formatDay(day)}" />
                {/if}
            </GuideFigure>
        </div>

        <GuideFigure
            caption="Entries by weekday and hour, over {period.label}."
            ready={ready && weekCells.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
            controls={choices.length > 2 ? serviceToggle : undefined}
        >
            <div bind:clientWidth={weekWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        weekHourChart(data.cells, {
                            width: Math.max(520, data.width),
                            module: 'activity',
                            label: 'Google activity by weekday and hour',
                            legend: 'Entries',
                            format: (value) => value.toLocaleString(),
                            empty: 'No entry for this service.',
                        })}
                    data={{
                        cells: weekCells.map((cell) => ({
                            dow: cell.dow,
                            hour: cell.hour,
                            value: cell.entries,
                        })),
                        width: weekWidth,
                    }}
                    share={{ name: 'activity-week', title: 'Google activity by weekday and hour' }}
                />
            </div>
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The history starts with the oldest entry your account still has{#if blank || (ready && oldest)}:
                    “<GuideValue
                        value={blank ? null : entryTitle(oldest!.action, oldest!.label)}
                    />”, on
                    <GuideValue value={blank ? null : formatDay(oldest!.at.slice(0, 10))} />{/if}.
                With auto-delete on, nothing is older than 3, 18 or 36 months, and it has been on by
                default for new accounts since 2020. Nothing is saved while a setting is paused,
                either.
            </p>
            {#if blank || (ready && summary && summary!.spanDays > 1)}
                <p>
                    {#if blank || emptyDays > 0}
                        Of the <GuideValue value={blank ? null : spanText} /> days from the first entry
                        to the last, <GuideValue value={blank ? null : daysText} />
                        {noun(blank ? 2 : summary!.days, 'has', 'have')} at least one and
                        <GuideValue value={blank ? null : emptyText} />
                        {noun(blank ? 2 : emptyDays, 'has', 'have')} none{:else}
                        Each of the <GuideValue value={blank ? null : spanText} /> days from the first
                        entry to the last has at least one{/if}{#if blank || busiest}; the busiest,
                        <GuideValue value={blank ? null : formatDay(busiest!.date)} />, has
                        <GuideValue value={blank ? null : busiest!.entries.toLocaleString()} />
                        {noun(blank ? 2 : busiest!.entries, 'entry', 'entries')}{/if}.
                </p>
            {/if}
        </div>

        <GuideFigure
            caption="One dot per entry, by date and time of day. Hover a dot to read it; click it to open its day above."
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
                        formatTooltip={entryTooltip}
                        onPointPick={(meta) => {
                            if (typeof meta.at === 'string') openDay(meta.at.slice(0, 10));
                        }}
                    />
                {/if}
            </div>
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={ready && days.length > 0}
            {placeholder}
            placeholderHeight={220}
            onSample={sampleOffer}
            {sampling}
        >
            <div bind:clientWidth={stripsWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        yearStripsChart(data.days, {
                            width: Math.max(560, data.width),
                            module: 'activity',
                            legend: 'Entries / day',
                            format: (value) => value.toLocaleString(),
                            onPick: openDay,
                            selected: data.selected,
                        })}
                    data={{ days: dailyEntries(days), width: stripsWidth, selected: day }}
                    share={{ name: 'activity-per-day', title: 'Google activity per day' }}
                />
            </div>
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/activity/explore')}>Open the Explorer</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .plot {
        width: 100%;
        min-height: 420px;
    }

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

    .sources {
        max-width: var(--guide-prose, 40rem);
    }

    .word {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
    }

    .word span {
        font-size: var(--text-label);
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
    }

    .word input {
        width: 16rem;
        max-width: 100%;
        padding: 0.4rem 0.8rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font: inherit;
        font-size: var(--text-small);
        color: hsl(var(--foreground));
    }

    .word input:focus-visible {
        outline: 2px solid var(--module-accent);
        outline-offset: 1px;
    }

    .word-count {
        padding-bottom: 0.45rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .empty {
        margin: 0;
        padding: 2.5rem 0;
        text-align: center;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }
</style>
