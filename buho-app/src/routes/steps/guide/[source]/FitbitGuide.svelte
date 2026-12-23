<script lang="ts">
    import { resolve } from '$app/paths';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import {
        getStepDays,
        getStepWeekHours,
        getStepsSummary,
    } from '#lib/data/queries/stepsGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { fitbitStepsListing } from '#lib/visualizations/healthGuide.ts';
    import StepDays from './StepDays.svelte';

    /**
     * What a Fitbit export holds on the steps, in two parts: a count for every
     * minute; then what the counts add up to.
     */
    const STEPS = [
        { id: 'steps-file', title: 'A count for every minute' },
        { id: 'steps-days', title: 'What the counts add up to' },
    ];

    const guide = new Guide({
        module: 'steps',
        source: 'fitbit',
        rows: 'steps',
        read: (range) => ({
            summary: getStepsSummary('fitbit', range),
            history: getStepDays('fitbit'),
            week: getStepWeekHours('fitbit', range),
        }),
        holds: ({ summary }) => summary.steps > 0,
        // The sample is an invented Garmin watch.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
</script>

<GuideShell {guide} steps={STEPS} unit={{ one: 'step', many: 'steps' }}>
    {#snippet lede()}
        A Fitbit writes down how many steps you took in every minute of the day. The export has each
        of those minutes, back to the first day of your account.
        {#if ready && guide.elsewhere.length > 0}
            Steps from {guide.elsewhere.map(({ label }) => label).join(' and ')} are loaded too: this
            guide reads the Fitbit’s.
        {/if}
    {/snippet}

    <GuideStep id="steps-file">
        <div class="guide-prose">
            <p>
                In the folder <code>Global Export Data</code>, each month has its file, such as
                <code>steps-2024-03-01.json</code>. It is one long list with an entry a minute:
            </p>
        </div>

        <JsonListing lines={fitbitStepsListing} label="One minute of a steps file" />

        <div class="guide-prose">
            <p>
                Most of the entries are zeros{#if blank || (ready && summary)}. The minutes with at
                    least one step are
                    <GuideValue value={() => summary!.packets.toLocaleString()} /> here{/if}.
                Nothing says whether you walked or ran, though 160 steps in a minute leave little
                doubt. Google’s newer exports have the same counts a second time, as spreadsheets,
                in a folder called <code>Physical Activity_GoogleData</code>.
            </p>
            <p>
                The times are in UTC, and the file doesn’t say it. They are shown in the time zone
                of your Fitbit profile, so the steps of a trip far away are at the hour it was at
                home. The pulse is written the same way and the nights are not: they have
                <a href={resolve('/health/guide/[source]', { source: 'fitbit' })}>
                    their own guide
                </a>.
            </p>
        </div>
    </GuideStep>

    <GuideStep id="steps-days">
        <StepDays source="fitbit" week={guide.figures?.week ?? []}>
            {#snippet emptyDay()}
                A day without a single step is a day the tracker stayed in a drawer, or was not
                synced in time:
            {/snippet}
        </StepDays>
    </GuideStep>
</GuideShell>
