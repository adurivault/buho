<script lang="ts">
    import { resolve } from '$app/paths';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { busiestDay } from '#lib/guide/days.ts';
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
        type ActivityPoint,
    } from '#lib/data/queries/activityGuideQueries.ts';
    import { serviceLabel } from '#lib/data/queries/activityQueries.ts';
    import type { DayAmount, WeekHourCell } from '#lib/data/queries/common.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import {
        countRows,
        entryMarks,
        entryTitle,
        searchListing,
        serviceChoices,
        videoListing,
    } from '#lib/visualizations/activityGuide.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';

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
    import DayPointsMap from '#lib/components/visualizations/guide/DayPointsMap.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';

    /**
     * What a Google My Activity export lists, told by what a reader learns
     * from it, in three parts: one entry and what comes with it, the
     * approximate location among them; the searches kept as typed and the
     * videos without durations; then one day, a week, and how far back it all
     * goes.
     */

    const STEPS = [
        { id: 'activity-entry', title: 'One entry' },
        { id: 'activity-searches', title: 'Searches and videos' },
        { id: 'activity-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'activity',
        source: 'google-activity',
        rows: 'entries',
        read: (range) => ({
            summary: getActivitySummary(range),
            history: getActivityDays(),
            points: getActivityPoints(range),
            youtube: getYouTubeNames(undefined, range),
            search: getSearchNames(undefined, range),
            locations: getLocationSources(range),
            spots: getPlacedSpots(undefined, range),
            oldest: getOldestEntry(),
        }),
        holds: ({ summary }) => summary.entries > 0,
    });
    const { blank, ready, day, days, period, spanDays, emptyDays } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const points = $derived(guide.figures?.points ?? []);
    const youtube = $derived(guide.figures?.youtube);
    const search = $derived(guide.figures?.search);
    const locations = $derived(guide.figures?.locations ?? []);
    const spots = $derived(guide.figures?.spots ?? []);
    const oldest = $derived(guide.figures?.oldest);
    const services = $derived(summary?.services.length ?? 0);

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
    const spanText = $derived(spanDays.toLocaleString());
    const daysText = $derived(days.length.toLocaleString());
    const emptyText = $derived(emptyDays.toLocaleString());

    /* --- one word, over the years ------------------------------------------- */

    let word = $state('');
    const wordSearch = guide.alongside(
        // The word the strips were drawn for, with its days.
        { word: '', days: [] as DayAmount[] },
        () => word.trim(),
        async (range) => {
            const searched = word.trim();
            return { word: searched, days: await getSearchDays(searched, range) };
        },
        // The whole history at once, a word once it has been typed.
        () => (word.trim() === '' ? 0 : 200)
    );
    const searches = $derived(wordSearch.value);
    const matches = $derived(searches.days.reduce((sum, { value }) => sum + value, 0));

    /* --- one day, then every week, one service or all ----------------------------- */

    const dayEntries = guide.ofDay(getDayEntries);
    const marks = $derived(entryMarks(dayEntries.value));

    const choices = $derived(serviceChoices(summary?.services ?? []));
    let weekService = $state('all');
    const weeks = guide.alongside(
        [] as WeekHourCell[],
        () => weekService,
        (range) => getWeekHours(weekService === 'all' ? null : weekService, range)
    );
    const week = $derived(weeks.value);
    /** The busiest hour of the week, for the service picked. */
    const weekPeak = $derived(peakCell(week));

    function entryTooltip({ service, action, label, at }: ActivityPoint) {
        return {
            title: serviceLabel(service),
            lines: [entryTitle(action, label), `${formatDay(at)}, ${at.slice(11, 16)}`],
        };
    }
</script>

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
    {#if searches.word}
        <span class="word-count">
            <span class="guide-value">{matches.toLocaleString()}</span>
            {plural(matches, 'search', 'searches')} with “{searches.word}”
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

<GuideShell
    {guide}
    steps={STEPS}
    unit={{ one: 'entry', many: 'entries' }}
    sample="an invented export"
>
    {#snippet lede()}
        Google My Activity is a list of almost everything you did on Google's services: searches,
        YouTube videos, places looked up on Maps, sometimes with your approximate location. One
        thing is missing: how long anything lasted.
    {/snippet}
    {#snippet detail()}
        from <GuideValue value={() => services.toLocaleString()} />
        {plural(services, 'service')}
    {/snippet}

    <GuideStep id="activity-entry">
        <div class="guide-prose">
            <p>
                The export is a folder per service, Search, YouTube, Maps and the others, each with
                a file called <code>My Activity.json</code>. Every entry in it is one thing you did:
                a search, a video, a place looked up. A search looks like this:
            </p>
        </div>

        <JsonListing lines={searchListing()} label="A search in a My Activity file" />

        <div class="guide-prose">
            <p>
                Besides the words and the time, there’s the account setting the entry was saved
                under, and sometimes a location. That location isn’t the place you searched for:
                it’s Google’s estimate of where you were, an area rather than an address, with its
                source, such as your device{#if blank || (ready && summary && located > 0)}. Here, <GuideValue
                        value={() => percent(located / summary!.entries)}
                    /> of the entries have one{#if blank || topSource}, most often “<GuideValue
                            value={() => topSource!}
                        />”{/if}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every area Google estimated, merged within about a hundred metres."
            ready={spots.length > 0}
            empty="No entry in this export has a location."
            placeholderHeight={360}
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

    <GuideStep id="activity-searches">
        <div class="guide-prose">
            <p>
                Every search is listed exactly as typed{#if blank || (ready && search && search!.made > 0)}:
                    <GuideValue value={() => search!.made.toLocaleString()} /> here,
                    <GuideValue value={() => search!.distinct.toLocaleString()} /> of them different{/if}.
                {#if blank || (ready && topSearch && topSearch!.entries > 1)}
                    The most frequent is “<GuideValue value={() => topSearch!.name} />”,
                    <GuideValue value={() => topSearch!.entries.toLocaleString()} />
                    times.
                {/if}
                When you clicked a result, there’s also a “Visited” entry with the site’s address{#if blank || (ready && topSite)}:
                    the most visited here is
                    <GuideValue value={() => topSite!.name} />,
                    <GuideValue value={() => topSite!.entries.toLocaleString()} />
                    {plural(topSite?.entries, 'visit')}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The searches made most often, word for word, and the sites reached most often from a result."
            ready={search !== undefined && search.made + search.siteCount > 0}
            empty="No search and no site in this export."
            placeholderHeight={300}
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
            ready={(search?.made ?? 0) > 0}
            empty="No search in this export."
            placeholderHeight={260}
            controls={wordControl}
        >
            {#if searches.days.length > 0}
                <GuideYearStrips
                    days={searches.days}
                    legend="Searches / day"
                    share={{
                        name: 'activity-searches-per-day',
                        title: 'Google searches per day',
                    }}
                />
            {:else if searches.word}
                <p class="empty">No search contains “{searches.word}”.</p>
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                YouTube is in the same list. Every video watched is an entry, with its channel{#if blank || (ready && youtube && youtube!.watched > 0)}:
                    <GuideValue value={() => youtube!.watched.toLocaleString()} /> here,
                    <GuideValue value={() => youtube!.videos.toLocaleString()} />
                    different{#if blank || topChannel}, most often from
                        <GuideValue value={() => topChannel!.name} />{/if}{/if}. Watch one three
                times, get three entries{#if blank || (ready && mostWatched)}: “<GuideValue
                        value={() => mostWatched!.name}
                    />” has
                    <GuideValue value={() => mostWatched!.entries.toLocaleString()} />{/if}.
            </p>
        </div>

        <JsonListing lines={videoListing()} label="A video in a My Activity file" />

        <div class="guide-prose">
            <p>
                There’s no duration: a video closed after the intro counts the same as one watched
                to the end. Ads are in the list too, tagged <code>
                    From Google Ads
                </code>{#if blank || (ready && youtube && youtube!.ads > 0)}:
                    <GuideValue value={() => youtube!.ads.toLocaleString()} /> here{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The channels with the most videos watched, and the videos watched the most times. Ads left out."
            ready={youtube !== undefined && youtube.watched > 0}
            empty="No YouTube video in this export."
            placeholderHeight={300}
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

    <GuideStep id="activity-days">
        <div class="guide-prose">
            <p>
                Every entry has its time in UTC, with no word of the time zone you were in. Here the
                times are shown in this browser’s time zone, so a search made one evening abroad can
                be shown in the middle of the night. With that in mind, a day can be laid out entry
                by entry{#if blank || (ready && day && dayEntries.value.length > 0)}:
                    <GuideValue value={() => dayEntries.value.length.toLocaleString()} />
                    {plural(dayEntries.value.length, 'entry', 'entries')} on the day shown{/if}.
                Every day added together, by weekday and hour, gives a week{#if blank || (ready && weekPeak)}:
                    the most entries are on
                    <GuideValue value={() => `${WEEKDAY_NAMES[weekPeak!.dow]}s`} /> around
                    <GuideValue value={() => hourLabel(weekPeak!.hour)} />{/if}.
            </p>
        </div>

        <GuideFigure
            id="activity-day"
            caption="One tick per entry; ads are pale. Hover or tap one to read it."
            placeholderHeight={150}
            bare
        >
            {#if day}
                <DayPicker />
                <DayLine {marks} label="Every entry of {formatDay(day)}" />
            {/if}
        </GuideFigure>

        <GuideFigure
            caption="Entries by weekday and hour, over {period.label}."
            ready={week.length > 0}
            empty="No entry for this service."
            placeholderHeight={300}
            controls={choices.length > 2 ? serviceToggle : undefined}
        >
            <GuideWeek cells={week} label="Google activity by weekday and hour" legend="Entries" />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The history starts with the oldest entry your account still has{#if blank || (ready && oldest)}:
                    “<GuideValue value={() => entryTitle(oldest!.action, oldest!.label)} />”, on
                    <GuideValue value={() => formatDay(oldest!.at)} />{/if}. With auto-delete on,
                nothing is older than 3, 18 or 36 months, and it has been on by default for new
                accounts since 2020. Nothing is saved while a setting is paused, either.
            </p>
            {#if blank || (ready && spanDays > 1)}
                <p>
                    {#if blank || emptyDays > 0}
                        Of the <GuideValue value={() => spanText} /> days from the first entry to the
                        last, <GuideValue value={() => daysText} />
                        {plural(days.length, 'has', 'have')} at least one and
                        <GuideValue value={() => emptyText} />
                        {plural(emptyDays, 'has', 'have')} none{:else}
                        Each of the <GuideValue value={() => spanText} /> days from the first entry to
                        the last has at least one{/if}{#if blank || busiest}; the busiest,
                        <GuideValue value={() => formatDay(busiest!.date)} />, has
                        <GuideValue value={() => busiest!.value.toLocaleString()} />
                        {plural(busiest?.value, 'entry', 'entries')}{/if}.
                </p>
            {/if}
        </div>

        <GuideFigure
            caption="One dot per entry, by date and time of day. Hover a dot to read it; click it to open its day above."
            ready={points.length > 0}
            placeholderHeight={480}
            bare
        >
            <GuideConstellation {points} tooltip={entryTooltip} />
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={days.length > 0}
            placeholderHeight={220}
        >
            <GuideYearStrips
                legend="Entries / day"
                share={{ name: 'activity-per-day', title: 'Google activity per day' }}
            />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/activity/explore')}>Open the Explorer</a>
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
