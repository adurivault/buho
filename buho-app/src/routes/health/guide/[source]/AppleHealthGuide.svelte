<script lang="ts">
    import { resolve } from '$app/paths';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import {
        getHealthDays,
        getHealthSummary,
        getNightsSummary,
    } from '#lib/data/queries/healthGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { formatHoursMinutes } from '#lib/utils/duration.ts';
    import { plural } from '#lib/utils/format.ts';
    import {
        EXAMPLE_NIGHT,
        appleNightListing,
        applePulseListing,
        stageRows,
    } from '#lib/visualizations/healthGuide.ts';
    import OneNight from './OneNight.svelte';
    import SignalDays from './SignalDays.svelte';

    /**
     * What the Health app has on the heart and the nights, in three parts: a line
     * of the file and what an Apple Watch writes on it; the nights, a line per
     * stage, whoever recorded them; then every day.
     */
    const STEPS = [
        { id: 'health-lines', title: 'A line for each reading' },
        { id: 'health-nights', title: 'The nights, stage by stage' },
        { id: 'health-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'health',
        source: 'apple-health',
        rows: 'readings',
        read: (range) => ({
            summary: getHealthSummary('apple-health', range),
            history: getHealthDays('apple-health'),
            nights: getNightsSummary('apple-health', range),
        }),
        holds: ({ summary, nights }) => summary.signals.length > 0 || nights.nights > 0,
        // The sample's heart rate is an invented Garmin's.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const nights = $derived(guide.figures?.nights);
    const pulse = $derived(summary?.signals.find(({ metric }) => metric === 'heart_rate'));
    const variability = $derived(summary?.signals.find(({ metric }) => metric === 'hrv_sdnn'));
    const stages = $derived(
        stageRows(nights ?? { stages: [] }, {
            deep: 'AsleepDeep',
            light: 'AsleepCore',
            rem: 'AsleepREM',
            asleep: 'AsleepUnspecified',
            awake: 'Awake',
        })
    );
</script>

<GuideShell {guide} steps={STEPS} unit={{ one: 'reading', many: 'readings' }}>
    {#snippet lede()}
        The iPhone’s Health app keeps your heart rate if you wear an Apple Watch, and your nights if
        anything recorded them. Its export has both, in the same file as your steps.
    {/snippet}

    <GuideStep id="health-lines">
        <div class="guide-prose">
            <p>
                Everything is in <code>export.xml</code>, one line to a reading. A watch worn all
                day reads the pulse every few minutes, and every few seconds during a workout, which
                makes for a lot of lines{#if blank || (ready && pulse)}:
                    <GuideValue value={() => pulse!.readings.toLocaleString()} /> of them here{/if}.
                One of them, cut at every attribute:
            </p>
        </div>

        <JsonListing lines={applePulseListing} label="A heart rate record of export.xml" />

        <div class="guide-prose">
            <p>
                A few times a day, when you sit still, the watch also measures how regular the beats
                are. The line looks the same, with
                <code>HeartRateVariabilitySDNN</code> as its type and milliseconds as its unit: over
                about a minute, how spread out the gaps between two beats are{#if blank || (ready && variability)}.
                    There are <GuideValue value={() => variability!.readings.toLocaleString()} /> here,
                    half of them over
                    <GuideValue
                        value={() => `${Math.round(variability!.median).toLocaleString()} ms`}
                    />{/if}. Garmin, Fitbit and Oura work out another figure from the same gaps,
                called RMSSD. One can’t be turned into the other, so two brands of watch won’t
                agree.
            </p>
            <p>
                The times are written with the offset the phone had on the day of the export, not on
                the day of the reading. They are put back on the clock of where you were, as far as
                the file says: the
                <a href={resolve('/steps/guide/[source]', { source: 'apple-health' })}>
                    guide on the steps
                </a> has the details.
            </p>
        </div>
    </GuideStep>

    <GuideStep id="health-nights">
        <div class="guide-prose">
            <p>
                A night is not one line but a dozen or two, one for each time you went from a stage
                to another{#if blank || (ready && nights && nights.nights > 0)}. There are
                    <GuideValue value={() => nights!.nights.toLocaleString()} />
                    {plural(nights?.nights, 'night', 'nights')} here{#if blank || nights!.medianSlept !== null},
                        half of them with more than
                        <GuideValue value={() => formatHoursMinutes(nights!.medianSlept! * 60)} /> of
                        sleep{/if}{/if}:
            </p>
        </div>

        <JsonListing lines={appleNightListing} label="A sleep record of export.xml" />

        <OneNight source="apple-health" example={EXAMPLE_NIGHT} />

        <div class="guide-prose">
            <p>
                Apple says <code>AsleepCore</code> for what the others call light sleep. The stages
                came with iOS 16, in 2022; before that, a watch wrote “asleep” and nothing more. A
                phone on its own only knows when it was put down for the night, and writes
                <code>InBed</code>. Other apps add their nights to the same file, the Garmin app
                with its stages for instance, when Garmin’s own export only has their totals.
            </p>
        </div>

        <GuideFigure
            caption="The share of the nights in each stage, and Apple’s word for it."
            ready={stages.length > 0}
            empty="No stage in these nights."
            placeholderHeight={200}
        >
            <RankedBars rows={stages} label="Share of the nights in each stage" />
        </GuideFigure>
    </GuideStep>

    <GuideStep id="health-days">
        <SignalDays
            source="apple-health"
            empty="No heart rate in this export: it takes an Apple Watch."
        >
            {#snippet opening()}With a watch, each day has hundreds of readings. Here is{/snippet}
            {#snippet gap()}
                It stops where the watch was off, or on its charger.
            {/snippet}
        </SignalDays>
    </GuideStep>
</GuideShell>
