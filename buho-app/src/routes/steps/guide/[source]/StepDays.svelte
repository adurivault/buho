<script lang="ts">
    import type { Snippet } from 'svelte';
    import { resolve } from '$app/paths';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideWeek from '#lib/components/guide/GuideWeek.svelte';
    import GuideYearStrips from '#lib/components/guide/GuideYearStrips.svelte';
    import type { WeekHourCell } from '#lib/data/queries/common.ts';
    import { getDayPackets, type StepSource } from '#lib/data/queries/stepsGuideQueries.ts';
    import { busiestDay } from '#lib/guide/days.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { plural } from '#lib/utils/format.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';
    import { medianSteps, packetMarks } from '#lib/visualizations/stepsGuide.ts';

    /**
     * What the counts add up to, whoever counted: one day window by window, the
     * week, then every day. The last part of each steps guide.
     */
    interface Props {
        source: StepSource;
        week: WeekHourCell[];
        /** Whether running steps are counted apart, and drawn darker. */
        countsRunning?: boolean;
        /** What a day without a step means, up to its figure. */
        emptyDay: Snippet;
    }

    let { source, week, countsRunning = false, emptyDay }: Props = $props();

    const { guide } = getGuideContext();
    const { blank, ready, days, period, spanDays, emptyDays } = $derived(guide);

    const busiest = $derived(busiestDay(days));
    const middle = $derived(medianSteps(days));
    const peak = $derived(peakCell(week));

    const packets = guide.ofDay((date) => getDayPackets(source, date));
    const dayPackets = $derived(packets.value);
    const marks = $derived(packetMarks(dayPackets, countsRunning));
    const dayTotal = $derived(dayPackets.reduce((sum, packet) => sum + packet.steps, 0));
</script>

<div class="guide-prose">
    <p>
        A window says how many steps, not when, so on a day’s line its steps are spread evenly over
        it. End to end, the windows give the day its shape{#if blank || (ready && guide.day && dayPackets.length > 0)}:
            <GuideValue value={() => dayTotal.toLocaleString()} />
            {plural(dayTotal, 'step')} on the day shown, in
            <GuideValue value={() => dayPackets.length.toLocaleString()} />
            {plural(dayPackets.length, 'window')}{/if}. Sorted by weekday and hour instead, the same
        windows show when you walk{#if blank || (ready && peak)}: most of all on
            <GuideValue value={() => `${WEEKDAY_NAMES[peak!.dow]}s`} /> around
            <GuideValue value={() => hourLabel(peak!.hour)} />{/if}.
    </p>
</div>

<GuideFigure
    id="steps-day"
    caption="One bar per window, as tall as its steps per minute. {countsRunning
        ? 'Dark bars hold running steps. '
        : ''}Hover or tap one to read it."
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
            {@render emptyDay()}
            <GuideValue value={() => emptyDays.toLocaleString()} />
            of the <GuideValue value={() => spanDays.toLocaleString()} /> days from the first to the last.
        {/if}
    </p>
</div>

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
