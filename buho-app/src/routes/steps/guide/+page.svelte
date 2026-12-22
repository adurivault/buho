<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';
    import { CATALOG_SOURCES } from '#lib/data/sources/catalog.ts';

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

    import {
        getCadenceBands,
        getDayPackets,
        getStepDays,
        getStepPoints,
        getStepWeekHours,
        getStepsSummary,
        type CadenceCount,
        type DayPacket,
        type StepDay,
        type StepPoint,
        type StepWeekHour,
        type StepsSummary,
    } from '#lib/data/queries/stepsGuideQueries.ts';
    import type { ConnectablePoint } from '#lib/data/queries/behaviorQueries.ts';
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
        cadenceRows,
        counterListing,
        dailySteps,
        focusDay,
        formatKm,
        formatSpan,
        medianSteps,
        packetMarks,
    } from '#lib/visualizations/stepsGuide.ts';

    /**
     * How a Garmin watch counts steps, told by what a reader learns from its
     * export, in two parts: two counters written now and then, walking set
     * against running; then one day, a week, and every day.
     *
     * Every sentence holds for any export and is rendered on the server for
     * whoever arrives from a search. The reader's own figures go inside those
     * sentences once an export is loaded, in `.guide-value`, never in a
     * sentence of their own. It describes the data and draws no conclusion
     * about the person.
     *
     * The figures read the watch's packets only: a phone's step windows never
     * went through the counters this guide describes.
     */

    const STEPS = [
        { id: 'steps-file', title: 'Two counters, not steps' },
        { id: 'steps-days', title: 'From one day to years' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'How a Garmin watch counts your steps';
    const DESCRIPTION =
        'What a Garmin export holds about your steps: two counters, walking and running, written now and then from midnight, and what they add up to day after day.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/steps/guide`,
        about: { '@type': 'Thing', name: 'Garmin Connect data export' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.steps && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('steps'));

    let sampling = $state(false);

    async function loadSample() {
        sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo('steps');
        } finally {
            sampling = false;
        }
    }

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<StepsSummary | null>(null);
    /** Every day of the export; `days` are the ones in the window. */
    let history = $state.raw<StepDay[]>([]);
    const amounts = $derived(history.map((day) => ({ date: day.date, value: day.steps })));
    const days = $derived(period.within(history));
    let points = $state.raw<StepPoint[]>([]);
    let cadence = $state<CadenceCount[]>([]);
    let week = $state.raw<StepWeekHour[]>([]);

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
                getStepsSummary(range),
                getStepDays(),
                getStepPoints(range),
                getCadenceBands(range),
                getStepWeekHours(range),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [summary, history, points, cadence, week] = read;
            loaded = true;
        })();
    });

    /** Steps are loaded, and some of them came off a Garmin watch. */
    const ready = $derived(hasData && loaded && (summary?.steps ?? 0) > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData || !loaded);
    /** Steps are loaded, but none from a watch. */
    const otherSources = $derived(hasData && loaded && history.length === 0);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : otherSources
              ? 'Drawn once a Garmin export is loaded: the steps here come from another one.'
              : loaded && !ready
                ? 'Nothing in the period picked above.'
                : 'Reading your export…'
    );
    const sampleOffer = $derived(hasData ? undefined : loadSample);

    const sourceLabel = (id: string) =>
        CATALOG_SOURCES.find((source) => source.id === id)?.label ?? id;
    const noun = (count: number, one: string, many: string) => (count === 1 ? one : many);

    /* --- what the prose quotes -------------------------------------------------- */

    const busiest = $derived(busiestDay(days));
    const middle = $derived(medianSteps(days));
    const emptyDays = $derived(summary ? Math.max(0, summary.spanDays - summary.days) : 0);
    const weekCells = $derived(
        week.map((cell) => ({ dow: cell.dow, hour: cell.hour, value: cell.steps }))
    );
    const peak = $derived(peakCell(weekCells));

    /* --- one day ------------------------------------------------------------- */

    const dayList = $derived(days.map((day) => day.date));
    let picked = $state<string | null>(null);
    const day = $derived(picked && dayList.includes(picked) ? picked : focusDay(days));

    function openDay(date: string) {
        picked = date;
        document.getElementById('steps-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayPackets = $state.raw<DayPacket[]>([]);
    let packetsFor: string | null = null;
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            packetsFor = null;
            dayPackets = [];
            return;
        }
        if (current === packetsFor) return;
        packetsFor = current;
        getDayPackets(current).then((rows) => {
            if (packetsFor === current) dayPackets = rows;
        });
    });

    const marks = $derived(packetMarks(dayPackets));
    const dayTotal = $derived(dayPackets.reduce((sum, packet) => sum + packet.steps, 0));

    /* --- every day ------------------------------------------------------------- */

    const matchedColor = $derived.by(() => {
        void themeStore.theme;
        return peakColor('steps');
    });

    let plotWidth = $state(0);
    const plotHeight = $derived(Math.round(Math.min(640, Math.max(420, plotWidth * 0.6))));

    function packetTooltip(meta: Record<string, unknown>) {
        const at = typeof meta.at === 'string' ? meta.at : '';
        const started = typeof meta.started === 'string' ? meta.started : at;
        const count = Number(meta.steps ?? 0);
        const running = Number(meta.runningSteps ?? 0);
        return {
            title: `${count.toLocaleString()} steps`,
            lines: [
                `${formatDay(at.slice(0, 10))}, ${started.slice(11, 16)}–${at.slice(11, 16)}`,
                ...(running > 0 ? [`${running.toLocaleString()} running`] : []),
            ],
            hint: 'Click to open this day',
        };
    }

    const stepsOf = (point: ConnectablePoint) => Number(point.metadata.steps ?? 0);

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

    let weekWidth = $state(0);
    let stripsWidth = $state(0);
</script>

<Seo title="Garmin step counts, explained — Buho" description={DESCRIPTION} jsonLd={articleLd} />

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Steps guide" source="garmin" title={TITLE}>
        {#snippet lede()}
            <p>
                A Garmin watch counts your steps all day. The export has every count it wrote, years
                of them, with walking and running apart.
                {#if ready && summary && summary.otherSources.length > 0}
                    Steps from {summary.otherSources.map(sourceLabel).join(' and ')} are loaded too: this
                    guide reads the watch's.
                {:else if otherSources}
                    None of the steps loaded come from a Garmin watch, so the figures here stay
                    empty: the Explorer draws them all.
                {/if}
                Let's explore what's in it.
            </p>
        {/snippet}
        {#if !otherSources}
            <GuidePeriodPicker
                {period}
                days={amounts}
                unit={{ one: 'step', many: 'steps' }}
                sample={sample ? 'an invented watch' : undefined}
                trackId="steps-guide"
            />
        {/if}
    </GuideHero>

    <GuideStep {...step('steps-file')}>
        <div class="guide-prose">
            <p>
                The watch doesn't log each step. It keeps two counters running from midnight, one
                for walking and one for running, and writes them down now and then{#if blank || (ready && summary && summary!.movingSpanSeconds !== null)}:
                    <GuideValue value={blank ? null : summary!.packets.toLocaleString()} /> times here,
                    about every
                    <GuideValue
                        value={blank ? null : formatSpan(summary!.movingSpanSeconds!)}
                    />{#if !blank && summary!.restingSpanSeconds !== null && formatSpan(summary!.restingSpanSeconds) === formatSpan(summary!.movingSpanSeconds!)},
                        moving or not{:else}&nbsp;while you moved{#if blank || summary!.restingSpanSeconds !== null},
                            every
                            <GuideValue
                                value={blank ? null : formatSpan(summary!.restingSpanSeconds!)}
                            /> at rest{/if}{/if}{/if}. Decoded, half an hour of it looks like this:
            </p>
        </div>

        <JsonListing lines={counterListing()} label="Half an hour of a monitoring file, decoded" />

        <div class="guide-prose">
            <p>
                The counters count strides, two steps each. A count is the difference between two
                writes: so many steps somewhere in that window, never the moment of each. Running is
                counted apart from walking{#if blank || (ready && summary && summary!.runningSteps > 0)}:
                    <GuideValue
                        value={blank ? null : percent(summary!.runningSteps / summary!.steps)}
                    />
                    of the steps here,
                    <GuideValue value={blank ? null : summary!.runningSteps.toLocaleString()} /> in all{/if}.
                Steps per minute tell the two apart: a walk is around 100 to 120 a minute, a run
                over 150.
            </p>
            <p>
                The watch also writes a distance, worked out from the steps rather than measured{#if blank || (ready && summary && summary!.distanceMeters > 0)}:
                    <GuideValue value={blank ? null : formatKm(summary!.distanceMeters)} /> here, over
                    <GuideValue
                        value={blank
                            ? null
                            : Math.round(summary!.activeSeconds / 3600).toLocaleString()}
                    />
                    hours of movement{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The steps by how fast they came, per minute of movement, with how much of each band was running."
            ready={ready && cadence.length > 0}
            placeholder={ready
                ? 'This export says nothing of how fast the steps came.'
                : placeholder}
            placeholderHeight={260}
            onSample={sampleOffer}
            {sampling}
        >
            <RankedBars rows={cadenceRows(cadence)} label="Steps by steps per minute" />
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('steps-days')}>
        <div class="guide-prose">
            <p>
                A window says how many steps, not when, so on a day’s line its steps are spread
                evenly over it. End to end, the windows give the day its shape{#if blank || (ready && day && dayPackets.length > 0)}:
                    <GuideValue value={blank ? null : dayTotal.toLocaleString()} />
                    {noun(blank ? 2 : dayTotal, 'step', 'steps')} on the day shown, in
                    <GuideValue value={blank ? null : dayPackets.length.toLocaleString()} />
                    {noun(blank ? 2 : dayPackets.length, 'window', 'windows')}{/if}. Every day added
                together, by weekday and hour, gives a week{#if blank || (ready && peak)}: you take
                    the most steps on
                    <GuideValue value={blank ? null : `${WEEKDAY_NAMES[peak!.dow]}s`} /> around
                    <GuideValue value={blank ? null : hourLabel(peak!.hour)} />{/if}.
            </p>
        </div>

        <div class="guide-anchor" id="steps-day">
            <GuideFigure
                caption="One bar per window between two writes, as tall as its steps per minute. Dark bars hold running steps. Hover or tap one to read it."
                ready={ready && day !== null}
                {placeholder}
                placeholderHeight={150}
                onSample={sampleOffer}
                {sampling}
                bare
            >
                {#if day}
                    <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                    <DayLine {marks} label="Every window of {formatDay(day)}" />
                {/if}
            </GuideFigure>
        </div>

        <GuideFigure
            caption="Steps by weekday and hour, over {period.label}. A window counts in the hour of its middle."
            ready={ready && weekCells.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
        >
            <div bind:clientWidth={weekWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        weekHourChart(data.cells, {
                            width: Math.max(520, data.width),
                            module: 'steps',
                            label: 'Steps by weekday and hour',
                            legend: 'Steps',
                            format: (value) => value.toLocaleString(),
                            empty: 'No step to lay out.',
                        })}
                    data={{ cells: weekCells, width: weekWidth }}
                    share={{ name: 'steps-week', title: 'Steps by weekday and hour' }}
                />
            </div>
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A day’s total is the sum of its windows{#if blank || (ready && busiest && middle !== null)}:
                    half of the days here are over
                    <GuideValue value={blank ? null : Math.round(middle!).toLocaleString()} /> steps,
                    and the busiest, <GuideValue value={blank ? null : formatDay(busiest!.date)} />,
                    has
                    <GuideValue value={blank ? null : busiest!.steps.toLocaleString()} />{/if}.
                {#if blank || (ready && summary && summary!.spanDays > 1 && emptyDays > 0)}
                    Of the <GuideValue value={blank ? null : summary!.spanDays.toLocaleString()} /> days
                    from the first to the last,
                    <GuideValue value={blank ? null : emptyDays.toLocaleString()} />
                    {noun(blank ? 2 : emptyDays, 'has', 'have')} no step at all.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One dot per window. The bars beside add up its steps, by month and by hour. Click a dot to open its day above."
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
                        barValue={stepsOf}
                        formatTooltip={packetTooltip}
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
                            module: 'steps',
                            legend: 'Steps / day',
                            format: (value) => value.toLocaleString(),
                            onPick: openDay,
                            selected: data.selected,
                        })}
                    data={{ days: dailySteps(days), width: stripsWidth, selected: day }}
                    share={{ name: 'steps-per-day', title: 'Steps per day' }}
                />
            </div>
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/steps/explore')}>Open the Explorer</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .plot {
        width: 100%;
        min-height: 420px;
    }
</style>
