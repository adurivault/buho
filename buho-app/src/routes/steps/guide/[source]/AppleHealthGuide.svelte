<script lang="ts">
    import { resolve } from '$app/paths';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import {
        getGaitSummary,
        getStepDays,
        getStepWeekHours,
        getStepsSummary,
        getWalkingSpeeds,
    } from '#lib/data/queries/stepsGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { formatKm, percent } from '#lib/utils/format.ts';
    import { formatSpan, healthListing, speedRows } from '#lib/visualizations/stepsGuide.ts';
    import StepDays from './StepDays.svelte';

    /**
     * What the Health app hands over, told by what a reader learns from it, in
     * three parts: one line of a very long file; what the phone notes about the
     * way you walk; then what the counts add up to.
     *
     * The nights and a watch's heart rate are in the same file, and in a guide of
     * the health ones.
     */
    const STEPS = [
        { id: 'steps-file', title: 'A million lines' },
        { id: 'steps-gait', title: 'How you walk' },
        { id: 'steps-days', title: 'What the counts add up to' },
    ];

    const guide = new Guide({
        module: 'steps',
        source: 'apple-health',
        rows: 'steps',
        read: (range) => ({
            summary: getStepsSummary('apple-health', range),
            history: getStepDays('apple-health'),
            week: getStepWeekHours('apple-health', range),
            gait: getGaitSummary(range),
            speeds: getWalkingSpeeds(range),
        }),
        holds: ({ summary }) => summary.steps > 0,
        // The sample is an invented Garmin watch.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const gait = $derived(guide.figures?.gait);
    const speeds = $derived(guide.figures?.speeds ?? []);
</script>

<GuideShell {guide} steps={STEPS} unit={{ one: 'step', many: 'steps' }}>
    {#snippet lede()}
        An iPhone counts your steps from the day you take it out of its box, asked to or not. The
        Health app exports them all, and next to them how fast you walk and how long your steps are.
        {#if ready && guide.elsewhere.length > 0}
            Steps from {guide.elsewhere.map(({ label }) => label).join(' and ')} are loaded too: this
            guide reads the phone’s.
        {/if}
    {/snippet}

    <GuideStep id="steps-file">
        <div class="guide-prose">
            <p>
                Nearly everything the Health app has is in one file, <code>export.xml</code>, with a
                line for each thing measured. A few years of a phone make a million of them, which
                is more than most text editors will open. Here is one, cut at every attribute:
            </p>
        </div>

        <JsonListing lines={healthListing} label="A step record of export.xml" />

        <div class="guide-prose">
            <p>
                The phone does not write each step. It counts them over a window, ten minutes at
                most, and starts another one when you set off again{#if blank || (ready && summary && summary.spanSeconds !== null)}:
                    <GuideValue value={() => summary!.packets.toLocaleString()} /> windows here, half
                    of them under
                    <GuideValue value={() => formatSpan(summary!.spanSeconds!)} />{/if}. Another
                line gives the distance over the same window{#if blank || (ready && summary && summary.distanceMeters > 0)},
                    <GuideValue value={() => formatKm(summary!.distanceMeters / 1000)} /> in all{/if}.
                Nothing says whether you walked or ran.
            </p>
            <p>
                Careful with the times. Each is written with an offset, <code>+0200</code> here, which
                is the one the phone had on the day of the export and not the one it had at the time:
                a winter walk comes out an hour late, and a week in Lima seven. Only a few records, the
                bedtimes and some workouts, keep the name of the place’s time zone, and the clock of all
                the others is set by them.
            </p>
            <p>
                Other apps write into the same file. A watch’s app adds its own steps, copied from
                its own service, so a walk with both on you is there twice. This guide keeps what
                Apple’s own devices counted. Your nights are in there as well, and your heart rate
                if you have an Apple Watch: those have
                <a href={resolve('/health/guide/[source]', { source: 'apple-health' })}>
                    their own guide
                </a>.
            </p>
        </div>
    </GuideStep>

    <GuideStep id="steps-gait">
        <div class="guide-prose">
            <p>
                In a pocket, on a flat stretch, the phone moves enough with each stride for the walk
                to be measured{#if blank || (ready && gait?.walking_speed)}. It was,
                    <GuideValue value={() => gait!.walking_speed!.readings.toLocaleString()} /> times
                    here, half of them under
                    <GuideValue
                        value={() =>
                            `${gait!.walking_speed!.median.toLocaleString(undefined, { maximumFractionDigits: 1 })} km/h`}
                    />{/if}.
                {#if blank || (ready && gait?.step_length)}
                    A step of yours is about
                    <GuideValue
                        value={() => `${Math.round(gait!.step_length!.median).toLocaleString()} cm`}
                    /> long.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="The walks measured, by speed."
            ready={speeds.length > 0}
            empty="This phone never measured a walk."
            placeholderHeight={260}
        >
            <RankedBars rows={speedRows(speeds)} label="Walks by speed" />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Two more measures come from the same strides. One is the share of the time both your
                feet are on the ground{#if blank || (ready && gait?.double_support)},
                    <GuideValue value={() => percent(gait!.double_support!.median / 100)} /> for you{/if}:
                it goes down as you speed up, and at a run it would be nothing. The other is how
                often one foot is quicker than the other, which on most walks is never. Neither
                depends on the shoes, but all of them depend on the pocket: a phone in a bag, or in
                your hand, measures nothing.
            </p>
        </div>
    </GuideStep>

    <GuideStep id="steps-days">
        <StepDays source="apple-health" week={guide.figures?.week ?? []}>
            {#snippet emptyDay()}
                A day without a single step is a day the phone was off, or never left the table:
            {/snippet}
        </StepDays>
    </GuideStep>
</GuideShell>
