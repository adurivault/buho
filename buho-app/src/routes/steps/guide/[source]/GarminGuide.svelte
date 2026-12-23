<script lang="ts">
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import {
        getCadenceBands,
        getStepDays,
        getStepWeekHours,
        getStepsSummary,
    } from '#lib/data/queries/stepsGuideQueries.ts';
    import { formatKm, percent } from '#lib/utils/format.ts';
    import { cadenceRows, counterListing, formatSpan } from '#lib/visualizations/stepsGuide.ts';

    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import StepDays from './StepDays.svelte';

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
        { id: 'steps-days', title: 'What the counts add up to' },
    ];

    const guide = new Guide({
        module: 'steps',
        source: 'garmin',
        rows: 'steps',
        read: (range) => ({
            summary: getStepsSummary('garmin', range),
            history: getStepDays('garmin'),
            cadence: getCadenceBands('garmin', range),
            week: getStepWeekHours('garmin', range),
        }),
        holds: ({ summary }) => summary.steps > 0,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const cadence = $derived(guide.figures?.cadence ?? []);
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
                    <GuideValue value={() => formatKm(summary!.distanceMeters / 1000)} /> here, over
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
        <StepDays source="garmin" week={guide.figures?.week ?? []} countsRunning>
            {#snippet emptyDay()}
                A day without a single step is a day without the watch, or one it never synced:
            {/snippet}
        </StepDays>
    </GuideStep>
</GuideShell>
