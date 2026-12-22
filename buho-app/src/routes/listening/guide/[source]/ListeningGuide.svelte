<script lang="ts">
    import type { Snippet } from 'svelte';
    import { resolve } from '$app/paths';
    import { trackControl } from '#lib/analytics.ts';
    import { listeningMeasure } from '#lib/stores/listeningMeasure.svelte.ts';

    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import GuideConstellation from '#lib/components/guide/GuideConstellation.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideWeek from '#lib/components/guide/GuideWeek.svelte';
    import GuideYearStrips from '#lib/components/guide/GuideYearStrips.svelte';
    import BarChartRace from '#lib/components/visualizations/BarChartRace.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';
    import DiscoverySediment from '#lib/components/visualizations/guide/DiscoverySediment.svelte';
    import type { PickedPlay, PlaysGuide } from './listening.svelte.ts';

    import type { DayAmount, WeekHourCell } from '#lib/data/queries/common.ts';
    import {
        getArtistMonths,
        getListeningDays,
        getListeningWeek,
        type ArtistMonth,
        type PlayPoint,
    } from '#lib/data/queries/listeningGuideQueries.ts';
    import type { Measure } from '#lib/data/sql/measure.ts';
    import type { PlaySource } from '#lib/types/play.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { formatDurationLong } from '#lib/utils/duration.ts';
    import { plural } from '#lib/utils/format.ts';
    import { MEASURE_OPTIONS, formatMeasure, measureAxisLabel } from '#lib/utils/measure.ts';
    import { longestDailyStreak } from '#lib/utils/streak.ts';
    import { topTotal } from '#lib/utils/totals.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';
    import { playMarks } from '#lib/visualizations/listeningGuide.ts';

    /**
     * What one service's listening export holds, told by what a reader learns
     * from it, in three parts: one row and what each of its fields says, then
     * where and when the plays happened, from one day to a week, then every
     * year at once.
     *
     * Each service records something else about a play, so the first part and
     * the sentences on its fields are the service's own guide's; what any
     * history of plays can draw is here.
     */
    interface Props {
        guide: PlaysGuide;
        play: PickedPlay<unknown>;
        source: PlaySource;
        /** The headings of the first two parts. */
        titles: [string, string];
        /** What one row is called. */
        word?: string;
        /** Whether the service records how long a play lasted. */
        timed?: boolean;
        sample?: string;
        lede: Snippet;
        /** The first part: a row of the file, and its fields. */
        row: Snippet;
        /** Where the plays came from, for a service that says it. */
        where?: Snippet;
        /** What the row's time is, up to the day laid out. */
        clock: Snippet;
        /** How far back the export goes. */
        years: Snippet;
        dayCaption: string;
    }

    let {
        guide,
        play,
        source,
        titles,
        word = 'play',
        timed = true,
        sample,
        lede,
        row,
        where,
        clock,
        years,
        dayCaption,
    }: Props = $props();

    const { blank, ready, day, period, spanDays, emptyDays } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const points = $derived(guide.figures?.points ?? []);
    const cohorts = $derived(guide.figures?.cohorts ?? []);

    /** Some play here has a length: there is a time to count, and to add up. */
    const hasTime = $derived(summary ? summary.minutes !== null : timed);

    /** What the charts count. Shared with the Explorer, where there is a choice. */
    const measure = $derived<Measure>(hasTime ? listeningMeasure.measure : 'plays');

    function pickMeasure(key: string) {
        trackControl('listening-guide', 'measure', key);
        listeningMeasure.set(key as Measure);
    }

    // svelte-ignore state_referenced_locally
    const weekly = guide.alongside<WeekHourCell[]>(
        [],
        () => measure,
        (range) => getListeningWeek(source, measure, range)
    );
    // svelte-ignore state_referenced_locally
    const daily = guide.alongside<DayAmount[]>(
        [],
        () => measure,
        (range) => getListeningDays(source, measure, range)
    );
    // svelte-ignore state_referenced_locally
    const monthly = guide.alongside<ArtistMonth[]>(
        [],
        () => measure,
        (range) => getArtistMonths(source, measure, range)
    );

    const peak = $derived(peakCell(weekly.value));
    /** The artist with the most over the whole history, as the race adds it up. */
    const topArtist = $derived(
        topTotal(
            monthly.value,
            (month) => month.name,
            (month) => month.value
        )
    );
    const streak = $derived(longestDailyStreak(guide.dayList));

    const playTooltip = ({ track, artist, at }: PlayPoint) => ({
        title: track ?? 'Unknown track',
        lines: [artist ?? '', `${formatDay(at)}, ${at.slice(11, 16)}`],
    });
</script>

{#snippet listened()}
    <GuideValue value={() => formatDurationLong(summary!.minutes ?? 0)} /> of listening
{/snippet}

{#snippet measureToggle()}
    {#if hasTime}
        <MeasureToggle
            options={MEASURE_OPTIONS}
            label="Count"
            value={measure}
            onChange={pickMeasure}
        />
    {/if}
{/snippet}

<GuideShell
    {guide}
    steps={[
        { id: 'listening-row', title: titles[0] },
        { id: 'listening-when', title: titles[1] },
        { id: 'listening-years', title: 'Every year at once' },
    ]}
    {lede}
    unit={{ one: word, many: `${word}s` }}
    detail={hasTime ? listened : undefined}
    {sample}
>
    <GuideStep id="listening-row">{@render row()}</GuideStep>

    <GuideStep id="listening-when">
        {@render where?.()}

        <div class="guide-prose">
            <p>
                {@render clock()}{#if blank || (ready && play.plays.length > 0)}:
                    <GuideValue value={() => play.plays.length.toLocaleString()} />
                    {plural(play.plays.length, word)} on the day shown{/if}. Every day added
                together, by weekday and hour, gives a week{#if blank || (ready && peak)}: you
                    listen most on
                    <GuideValue value={() => `${WEEKDAY_NAMES[peak!.dow]}s`} /> around
                    <GuideValue value={() => hourLabel(peak!.hour)} />{/if}.
            </p>
        </div>

        <GuideFigure id="listening-day" caption={dayCaption} placeholderHeight={150} bare>
            <DayPicker />
            <DayLine
                marks={playMarks(play.plays)}
                selected={String(play.index)}
                label="Every play of {formatDay(day ?? '')}"
                onSelect={(id) => play.pick(Number(id))}
            />
        </GuideFigure>

        <GuideFigure
            caption="One cell per hour of each weekday, over {period.label}."
            ready={weekly.value.length > 0}
            placeholderHeight={300}
            controls={measureToggle}
        >
            <GuideWeek
                cells={weekly.value}
                label="Listening by weekday and hour"
                legend={measureAxisLabel(measure)}
                format={(value) => formatMeasure(measure, value)}
            />
        </GuideFigure>
    </GuideStep>

    <GuideStep id="listening-years">
        <div class="guide-prose">
            <p>
                {@render years()}
                {#if blank || (ready && topArtist)}
                    Over {period.range ? period.label : 'the whole history'},
                    <GuideValue value={() => topArtist!.name} /> comes first, with
                    <GuideValue value={() => formatMeasure(measure, topArtist!.value)} />, and the
                    race below shows, month by month, who was ahead when.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="A running total per artist, month by month. A bar stops growing when you stop playing that artist."
            ready={monthly.value.length > 0}
            placeholderHeight={420}
            bare
            controls={measureToggle}
        >
            <BarChartRace
                trackId="listening-artist-race"
                title="Artists over time"
                showTitle={false}
                rows={monthly.value}
                formatValue={(value) => formatMeasure(measure, value)}
                ariaLabel="Bar chart race of cumulative listening by artist"
                loadingLabel="Loading the artist race…"
                minWidth={600}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A track is new the month of its first play, and heard before after that{#if blank || ready}:
                    <GuideValue value={() => summary!.tracks.toLocaleString()} /> different tracks here,
                    by
                    <GuideValue value={() => summary!.artists.toLocaleString()} />
                    {plural(summary?.artists, 'artist')}{/if}. So every month of the history is part
                new music, part old.
            </p>
        </div>

        <GuideFigure
            caption="Each column is a month. The bright top layer is the tracks first heard that month."
            ready={cohorts.length > 0}
            placeholderHeight={360}
        >
            <DiscoverySediment data={cohorts} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Last, every {word} at once: one dot each, by date and time of day, then one row of days
                per year.
                {#if blank || (ready && streak.length > 1)}
                    The longest run of days with music lasts
                    <GuideValue value={() => streak.length.toLocaleString()} />
                    days{#if blank || streak.start}, from <GuideValue
                            value={() => formatDay(streak.start!)}
                        />{/if}{#if blank || emptyDays > 0}, and <GuideValue
                            value={() => emptyDays.toLocaleString()}
                        />
                        of the
                        <GuideValue value={() => spanDays.toLocaleString()} /> days from the first {word}
                        to the last {plural(emptyDays, 'has', 'have')} none{/if}.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One dot per {word}, by date and time of day. Hover a dot to see the track; click it to open its day above."
            ready={points.length > 0}
            placeholderHeight={480}
            bare
        >
            <GuideConstellation {points} tooltip={playTooltip} />
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={daily.value.length > 0}
            placeholderHeight={240}
            controls={measureToggle}
        >
            <GuideYearStrips
                days={daily.value}
                legend="{measureAxisLabel(measure)} / day"
                format={(value) => formatMeasure(measure, value)}
                share={{ name: 'listening-calendar', title: 'Listening by day' }}
            />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/listening/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/listening/others')}>See Others</a>
        </div>
    </GuideStep>
</GuideShell>
