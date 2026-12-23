<script lang="ts">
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
    import { EXAMPLE_NIGHT, ouraNightListing, stageRows } from '#lib/visualizations/healthGuide.ts';
    import OneNight from './OneNight.svelte';
    import SignalDays from './SignalDays.svelte';

    /**
     * What an Oura ring's export holds, in two parts: a night, which is one row
     * with a digit for every five minutes; then the heart rate, day after day.
     */
    const STEPS = [
        { id: 'health-nights', title: 'A night in one row' },
        { id: 'health-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'health',
        source: 'oura',
        rows: 'readings',
        read: (range) => ({
            summary: getHealthSummary('oura', range),
            history: getHealthDays('oura'),
            nights: getNightsSummary('oura', range),
        }),
        holds: ({ summary, nights }) => summary.signals.length > 0 || nights.nights > 0,
        // The sample is an invented Garmin watch.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const nights = $derived(guide.figures?.nights);
    const pulse = $derived(summary?.signals.find(({ metric }) => metric === 'heart_rate'));
    const variability = $derived(summary?.signals.find(({ metric }) => metric === 'hrv_rmssd'));
    const stages = $derived(
        stageRows(nights ?? { stages: [] }, { deep: '1', light: '2', rem: '3', awake: '4' })
    );
</script>

<GuideShell {guide} steps={STEPS} unit={{ one: 'reading', many: 'readings' }}>
    {#snippet lede()}
        An Oura ring is mostly there for the night, and so is its export: a row for each one, with
        its stages, your heart rate and its variability, five minutes by five minutes.
    {/snippet}

    <GuideStep id="health-nights">
        <div class="guide-prose">
            <p>
                The export is a zip of some forty spreadsheets. Most have a score a day, for sleep,
                readiness or activity. The measures behind the scores are in two of them, and the
                nights in <code>
                    sleepmodel.csv
                </code>{#if blank || (ready && nights && nights.nights > 0)}:
                    <GuideValue value={() => nights!.nights.toLocaleString()} />
                    {plural(nights?.nights, 'row')} here{#if blank || nights!.medianSlept !== null},
                        half of them with more than
                        <GuideValue value={() => formatHoursMinutes(nights!.medianSlept! * 60)} /> of
                        sleep{/if}{/if}. A few of its columns:
            </p>
        </div>

        <JsonListing lines={ouraNightListing} syntax="sqlite" label="A night of sleepmodel.csv" />

        <div class="guide-prose">
            <p>
                The stages are the long number. Each digit is five minutes: 1 is deep sleep, 2 light
                sleep, 3 REM and 4 awake. Laid out on a clock, that number is the whole night:
            </p>
        </div>

        <OneNight
            source="oura"
            example={EXAMPLE_NIGHT}
            caption="Under the stages, the heart rate variability."
        />

        <GuideFigure
            caption="The share of the nights in each stage, and Oura’s digit for it."
            ready={stages.length > 0}
            empty="No stage in these nights."
            placeholderHeight={200}
        >
            <RankedBars rows={stages} label="Share of the nights in each stage" />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The variability is the RMSSD, how much the gap between two heartbeats differs from
                the next, in milliseconds{#if blank || (ready && variability)}: about
                    <GuideValue
                        value={() => `${Math.round(variability!.median).toLocaleString()} ms`}
                    /> here{/if}. Fitbit and Garmin use the same one; Apple uses another, SDNN, that
                can’t be compared with it. Naps are rows too, and so is a rest without sleep, which
                is left out here.
            </p>
        </div>
    </GuideStep>

    <GuideStep id="health-days">
        <SignalDays source="oura" empty="No heart rate in this export.">
            {#snippet opening()}
                The heart rate has its own file, <code>heartrate.csv</code>, awake and asleep{#if blank || (ready && pulse)}:
                    <GuideValue value={() => pulse!.readings.toLocaleString()} />
                    {plural(pulse?.readings, 'reading')} here{/if}. Its times are in UTC, unlike
                those of the nights, so they are put on the clock of the nearest night. Here is
            {/snippet}
            {#snippet gap()}
                During the day the ring reads the pulse now and then, when your hand is still, so
                the curve has more holes than at night.
            {/snippet}
        </SignalDays>

        <div class="guide-prose">
            <p>
                Your steps are not here. The export has one figure a day for them, and nothing on
                when you walked.
            </p>
        </div>
    </GuideStep>
</GuideShell>
