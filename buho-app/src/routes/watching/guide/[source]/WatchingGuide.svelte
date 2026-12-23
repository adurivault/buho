<script lang="ts">
    import type { Snippet } from 'svelte';
    import { resolve } from '$app/paths';
    import type { WeekHourCell } from '#lib/data/queries/common.ts';
    import {
        RUN_GAP_MINUTES,
        getShowMonths,
        getWatchingWeek,
        type ShowMonth,
        type ViewingPoint,
    } from '#lib/data/queries/watchingGuideQueries.ts';
    import type { WatchingSource } from '#lib/types/watching.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { formatDuration, formatDurationLong } from '#lib/utils/duration.ts';
    import { plural } from '#lib/utils/format.ts';
    import { topTotal } from '#lib/utils/totals.ts';
    import { seriesSpansChart } from '#lib/visualizations/d3/seriesSpans.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';
    import {
        minuteRows,
        runRows,
        seriesSpans,
        viewingMarks,
    } from '#lib/visualizations/watchingGuide.ts';
    import type { PickedViewing, ViewingsGuide } from './watching.svelte.ts';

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
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import BarChartRace from '#lib/components/visualizations/BarChartRace.svelte';

    /**
     * What one service's export says about what was watched, in three parts: one
     * row and what it has on a title, then what a start and a length give, an
     * evening and its episodes in a row, then the years.
     *
     * Each service writes its rows another way, so the first part and the
     * sentence on the time are the service's own guide's; what any history of
     * viewings can draw is here.
     */
    interface Props {
        guide: ViewingsGuide;
        picked: PickedViewing;
        source: WatchingSource;
        /** The heading of the first part. */
        title: string;
        sample?: string;
        lede: Snippet;
        /** The first part: a row of the file, and its fields. */
        row: Snippet;
        /** What the export calls its profiles, for one that has some. */
        profiles?: string;
        /** What the row's time is, up to the day laid out. */
        clock: Snippet;
    }

    let { guide, picked, source, title, sample, lede, row, profiles, clock }: Props = $props();

    const { blank, ready, day, period } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const places = $derived(guide.figures?.places);
    const runs = $derived(guide.figures?.runs ?? []);
    const spans = $derived(seriesSpans(guide.figures?.series ?? []));
    const points = $derived(guide.figures?.points ?? []);
    const longest = $derived(runs[0] ?? null);

    // svelte-ignore state_referenced_locally
    const weekly = guide.alongside<WeekHourCell[]>(
        [],
        () => '',
        (range) => getWatchingWeek(source, range)
    );
    // svelte-ignore state_referenced_locally
    const monthly = guide.alongside<ShowMonth[]>(
        [],
        () => '',
        (range) => getShowMonths(source, range)
    );
    const peak = $derived(peakCell(weekly.value));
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

{#snippet detail()}
    <GuideValue value={() => summary!.viewings.toLocaleString()} />
    {plural(summary?.viewings, 'viewing')}
{/snippet}

<GuideShell
    {guide}
    steps={[
        { id: 'watching-row', title },
        { id: 'watching-evening', title: 'Evenings, and the next episode' },
        { id: 'watching-years', title: 'Every series at once' },
    ]}
    {lede}
    {detail}
    unit={{ one: 'watched', many: 'watched' }}
    format={formatDurationLong}
    {sample}
>
    <GuideStep id="watching-row">
        {@render row()}

        <GuideFigure
            caption={profiles
                ? 'Time watched on each kind of device, and by each profile.'
                : 'Time watched on each kind of device.'}
            ready={places !== undefined && places.devices.length > 0}
            placeholderHeight={220}
        >
            {#if places}
                <div class="columns" class:two={profiles}>
                    <section aria-label="Devices">
                        <h3>Devices</h3>
                        <RankedBars rows={minuteRows(places.devices)} label="Devices" verbatim />
                    </section>
                    {#if profiles}
                        <section aria-label={profiles}>
                            <h3>{profiles}</h3>
                            <RankedBars
                                rows={minuteRows(places.profiles)}
                                label={profiles}
                                verbatim
                            />
                        </section>
                    {/if}
                </div>
            {/if}
        </GuideFigure>
    </GuideStep>

    <GuideStep id="watching-evening">
        <div class="guide-prose">
            <p>
                {@render clock()}{#if blank || (ready && picked.viewings.length > 0)}:
                    <GuideValue value={() => picked.viewings.length.toLocaleString()} />
                    {plural(picked.viewings.length, 'viewing')} on the day shown{/if}.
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
                    marks={viewingMarks(picked.viewings)}
                    selected={String(picked.index)}
                    label="Everything watched on {formatDay(day)}"
                    onSelect={(id) => picked.pick(Number(id))}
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
        gap: 2rem;
    }

    @media (min-width: 721px) {
        .columns.two {
            grid-template-columns: repeat(2, minmax(0, 1fr));
        }
    }

    h3 {
        margin: 0 0 0.75rem;
        font-size: var(--text-body);
        font-weight: 600;
    }
</style>
