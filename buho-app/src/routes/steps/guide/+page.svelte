<script lang="ts">
    import { resolve } from '$app/paths';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { busiestDay } from '#lib/guide/days.ts';
    import {
        getCadenceBands,
        getDayPackets,
        getStepDays,
        getStepPoints,
        getStepWeekHours,
        getStepsSummary,
        type StepPoint,
    } from '#lib/data/queries/stepsGuideQueries.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { formatKm, percent, plural } from '#lib/utils/format.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';
    import {
        cadenceRows,
        counterListing,
        formatSpan,
        medianSteps,
        packetMarks,
    } from '#lib/visualizations/stepsGuide.ts';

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

    /**
     * How a Garmin watch counts steps, told by what a reader learns from its
     * export, in two parts: two counters written now and then, walking set
     * against running; then one day, a week, and every day.
     *
     * The figures read the watch's packets only: a phone's step windows never
     * went through the counters this guide describes.
     */

    const STEPS = [
        { id: 'steps-file', title: 'Two counters, not steps' },
        { id: 'steps-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'steps',
        source: 'garmin',
        rows: 'steps',
        read: (range) => ({
            summary: getStepsSummary(range),
            history: getStepDays(),
            points: getStepPoints(range),
            cadence: getCadenceBands(range),
            week: getStepWeekHours(range),
        }),
        holds: ({ summary }) => summary.steps > 0,
    });
    const { blank, ready, days, period, spanDays, emptyDays } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const points = $derived(guide.figures?.points ?? []);
    const cadence = $derived(guide.figures?.cadence ?? []);
    const week = $derived(guide.figures?.week ?? []);

    /* --- what the prose quotes -------------------------------------------------- */

    const busiest = $derived(busiestDay(days));
    const middle = $derived(medianSteps(days));
    const peak = $derived(peakCell(week));

    const packets = guide.ofDay(getDayPackets);
    const dayPackets = $derived(packets.value);
    const marks = $derived(packetMarks(dayPackets));
    const dayTotal = $derived(dayPackets.reduce((sum, packet) => sum + packet.steps, 0));

    function packetTooltip({ steps, runningSteps, started, at }: StepPoint) {
        return {
            title: `${steps.toLocaleString()} steps`,
            lines: [
                `${formatDay(at)}, ${started.slice(11, 16)}–${at.slice(11, 16)}`,
                ...(runningSteps > 0 ? [`${runningSteps.toLocaleString()} running`] : []),
            ],
        };
    }
</script>

<GuideShell {guide} steps={STEPS} unit={{ one: 'step', many: 'steps' }} sample="an invented watch">
    {#snippet lede()}
        A Garmin watch counts your steps all day. The export has every count it wrote, years of
        them, with walking and running apart.
        {#if ready && guide.elsewhere.length > 0}
            Steps from {guide.elsewhere.map(({ label }) => label).join(' and ')} are loaded too: this
            guide reads the watch's.
        {/if}
    {/snippet}

    <GuideStep id="steps-file">
        <div class="guide-prose">
            <p>
                The watch doesn't log each step. It keeps two counters running from midnight, one
                for walking and one for running, and writes them down now and then{#if blank || (ready && summary && summary!.movingSpanSeconds !== null)}:
                    <GuideValue value={() => summary!.packets.toLocaleString()} /> times here, about every
                    <GuideValue
                        value={() => formatSpan(summary!.movingSpanSeconds!)}
                    />{#if !blank && summary!.restingSpanSeconds !== null && formatSpan(summary!.restingSpanSeconds) === formatSpan(summary!.movingSpanSeconds!)},
                        moving or not{:else}&nbsp;while you moved{#if blank || summary!.restingSpanSeconds !== null},
                            every
                            <GuideValue value={() => formatSpan(summary!.restingSpanSeconds!)} /> at rest{/if}{/if}{/if}.
                Decoded, half an hour of it looks like this:
            </p>
        </div>

        <JsonListing lines={counterListing()} label="Half an hour of a monitoring file, decoded" />

        <div class="guide-prose">
            <p>
                The counters count strides, two steps each. A count is the difference between two
                writes: so many steps somewhere in that window, never the moment of each. Running is
                counted apart from walking{#if blank || (ready && summary && summary!.runningSteps > 0)}:
                    <GuideValue value={() => percent(summary!.runningSteps / summary!.steps)} />
                    of the steps here,
                    <GuideValue value={() => summary!.runningSteps.toLocaleString()} /> in all{/if}.
                Steps per minute tell the two apart: a walk is around 100 to 120 a minute, a run
                over 150.
            </p>
            <p>
                The watch also writes a distance, worked out from the steps rather than measured{#if blank || (ready && summary && summary!.distanceMeters > 0)}:
                    <GuideValue value={() => formatKm(summary!.distanceMeters)} /> here, over
                    <GuideValue
                        value={() => Math.round(summary!.activeSeconds / 3600).toLocaleString()}
                    />
                    hours of movement{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The steps by how fast they came, per minute of movement, with how much of each band was running."
            ready={cadence.length > 0}
            empty="This export says nothing of how fast the steps came."
            placeholderHeight={260}
        >
            <RankedBars rows={cadenceRows(cadence)} label="Steps by steps per minute" />
        </GuideFigure>
    </GuideStep>

    <GuideStep id="steps-days">
        <div class="guide-prose">
            <p>
                A window says how many steps, not when, so on a day’s line its steps are spread
                evenly over it. End to end, the windows give the day its shape{#if blank || (ready && guide.day && dayPackets.length > 0)}:
                    <GuideValue value={() => dayTotal.toLocaleString()} />
                    {plural(dayTotal, 'step')} on the day shown, in
                    <GuideValue value={() => dayPackets.length.toLocaleString()} />
                    {plural(dayPackets.length, 'window')}{/if}. Every day added together, by weekday
                and hour, gives a week{#if blank || (ready && peak)}: you take the most steps on
                    <GuideValue value={() => `${WEEKDAY_NAMES[peak!.dow]}s`} /> around
                    <GuideValue value={() => hourLabel(peak!.hour)} />{/if}.
            </p>
        </div>

        <GuideFigure
            id="steps-day"
            caption="One bar per window between two writes, as tall as its steps per minute. Dark bars hold running steps. Hover or tap one to read it."
            placeholderHeight={150}
            bare
        >
            {#if guide.day}
                <DayPicker />
                <DayLine {marks} label="Every window of {formatDay(guide.day)}" />
            {/if}
        </GuideFigure>

        <GuideFigure
            caption="Steps by weekday and hour, over {period.label}. A window counts in the hour of its middle."
            ready={week.length > 0}
            empty="No step to lay out."
            placeholderHeight={300}
        >
            <GuideWeek cells={week} label="Steps by weekday and hour" legend="Steps" />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A day’s total is the sum of its windows{#if blank || (ready && busiest && middle !== null)}:
                    half of the days here are over
                    <GuideValue value={() => Math.round(middle!).toLocaleString()} /> steps, and the busiest,
                    <GuideValue value={() => formatDay(busiest!.date)} />, has
                    <GuideValue value={() => busiest!.value.toLocaleString()} />{/if}.
                {#if blank || (ready && spanDays > 1 && emptyDays > 0)}
                    Of the <GuideValue value={() => spanDays.toLocaleString()} /> days from the first
                    to the last,
                    <GuideValue value={() => emptyDays.toLocaleString()} />
                    {plural(emptyDays, 'has', 'have')} no step at all.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One dot per window. The bars beside add up its steps, by month and by hour. Click a dot to open its day above."
            ready={points.length > 0}
            placeholderHeight={480}
            bare
        >
            <GuideConstellation
                {points}
                barValue={(point) => point.steps}
                tooltip={packetTooltip}
            />
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={days.length > 0}
            placeholderHeight={220}
        >
            <GuideYearStrips
                legend="Steps / day"
                share={{ name: 'steps-per-day', title: 'Steps per day' }}
            />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/steps/explore')}>Open the Explorer</a>
        </div>
    </GuideStep>
</GuideShell>
