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
        fitbitPulseListing,
        stageRows,
    } from '#lib/visualizations/healthGuide.ts';
    import OneNight from './OneNight.svelte';
    import SignalDays from './SignalDays.svelte';

    /**
     * What a Fitbit account has on the heart and the nights, in three parts: a
     * pulse every few seconds, and the clock it is written on; the nights; then
     * every day.
     */
    const STEPS = [
        { id: 'health-pulse', title: 'A pulse every few seconds' },
        { id: 'health-nights', title: 'The nights, stage by stage' },
        { id: 'health-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'health',
        source: 'fitbit',
        rows: 'readings',
        read: (range) => ({
            summary: getHealthSummary('fitbit', range),
            history: getHealthDays('fitbit'),
            nights: getNightsSummary('fitbit', range),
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
        stageRows(nights ?? { stages: [] }, {
            deep: 'deep',
            light: 'light',
            rem: 'rem',
            asleep: 'asleep',
            awake: 'wake, awake, restless',
        })
    );
</script>

<GuideShell {guide} steps={STEPS} unit={{ one: 'reading', many: 'readings' }}>
    {#snippet lede()}
        A Fitbit reads your pulse every few seconds and cuts your nights into stages. Google Takeout
        hands all of it over, in thousands of small files.
    {/snippet}

    <GuideStep id="health-pulse">
        <div class="guide-prose">
            <p>
                Most of the export is a folder called <code>Global Export Data</code>, with a file a
                day for the heart rate and a file a month for the rest. The day’s file is a long
                list, one entry every five to fifteen seconds:
            </p>
        </div>

        <JsonListing lines={fitbitPulseListing} label="One heart rate of a Fitbit export" />

        <div class="guide-prose">
            <p>
                A year of that is a few million entries, more than any chart can show. The charts
                here have one reading a minute, the average of the ones the tracker was sure of{#if blank || (ready && pulse)}:
                    <GuideValue value={() => pulse!.readings.toLocaleString()} />
                    {plural(pulse?.readings, 'minute')} in all{/if}.
            </p>
            <p>
                The clock takes some care. The heart rate and the
                <a href={resolve('/steps/guide/[source]', { source: 'fitbit' })}>steps</a> are written
                in UTC, the nights on the clock of the place you slept in, and neither says so. The export
                doesn’t say where you were either, only the time zone set in your profile, and the pulse
                is shown on that one. At home everything lines up. On a trip, the nights are at the local
                time and the pulse is still at home.
            </p>
        </div>
    </GuideStep>

    <GuideStep id="health-nights">
        <div class="guide-prose">
            <p>
                A night has its beginning, its end, and a list of stretches between the two, each
                with its stage and its length in seconds{#if blank || (ready && nights && nights.nights > 0)}.
                    There are
                    <GuideValue value={() => nights!.nights.toLocaleString()} />
                    {plural(nights?.nights, 'night', 'nights')} here{#if blank || nights!.medianSlept !== null},
                        half of them with more than
                        <GuideValue value={() => formatHoursMinutes(nights!.medianSlept! * 60)} /> of
                        sleep{/if}{/if}. A second list, <code>shortData</code>, has the times you
                woke up for three minutes or less. They are cut out of the stages here.
            </p>
        </div>

        <OneNight
            source="fitbit"
            example={EXAMPLE_NIGHT}
            caption="Under the stages, the heart rate variability."
        />

        <div class="guide-prose">
            <p>
                Short naps and older trackers have no stages: only <code>asleep</code>,
                <code>restless</code> and <code>awake</code>, told by how much you moved. Recent
                ones add the heart rate variability, in a small <code>.csv</code> file for each
                night. It is the RMSSD, how much the gap between two heartbeats differs from the
                next, averaged over five minutes{#if blank || (ready && variability)}: about
                    <GuideValue
                        value={() => `${Math.round(variability!.median).toLocaleString()} ms`}
                    /> here{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The share of the nights in each stage, and Fitbit’s word for it."
            ready={stages.length > 0}
            empty="No stage in these nights."
            placeholderHeight={200}
        >
            <RankedBars rows={stages} label="Share of the nights in each stage" />
        </GuideFigure>
    </GuideStep>

    <GuideStep id="health-days">
        <SignalDays source="fitbit" empty="No heart rate in this export.">
            {#snippet opening()}At a reading a minute, a day is a detailed line. Here is{/snippet}
            {#snippet gap()}
                It stops where the tracker felt no pulse, off the wrist most of the time.
            {/snippet}
        </SignalDays>
    </GuideStep>
</GuideShell>
