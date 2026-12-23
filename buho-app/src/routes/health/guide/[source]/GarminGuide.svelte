<script lang="ts">
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import HeartbeatRows from '#lib/components/guide/HeartbeatRows.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RhythmDots from '#lib/components/guide/RhythmDots.svelte';
    import {
        getDayReadings,
        getHealthDays,
        getHealthSummary,
        getNightsSummary,
    } from '#lib/data/queries/healthGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { clock, formatDay } from '#lib/utils/dates.ts';
    import { formatHoursMinutes } from '#lib/utils/duration.ts';
    import { plural } from '#lib/utils/format.ts';
    import {
        EXAMPLE_EVERY,
        EXAMPLE_PLAIN_NIGHT,
        EXAMPLE_RHYTHM,
        GUIDE_METRICS,
        RHYTHM_MINUTES,
        formatEvery,
        metricLabel,
        metricUnit,
        monitoringListing,
        rhythmRows,
        rhythmStart,
    } from '#lib/visualizations/healthGuide.ts';
    import OneNight from './OneNight.svelte';
    import SignalDays from './SignalDays.svelte';

    /**
     * What a Garmin watch writes about the heart, stress and breathing, told
     * one idea at a time: the three signals and the rhythm each is written at,
     * shown on half an hour of the reader's own readings, and how the stress
     * score is made; then the nights, and every day.
     */

    const STEPS = [
        { id: 'health-rhythms', title: 'Three signals' },
        { id: 'health-nights', title: 'The nights' },
        { id: 'health-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'health',
        source: 'garmin',
        rows: 'readings',
        read: (range) => ({
            summary: getHealthSummary('garmin', range),
            history: getHealthDays('garmin'),
            nights: getNightsSummary('garmin', range),
        }),
        holds: ({ summary, nights }) => summary.signals.length > 0 || nights.nights > 0,
    });
    const { blank, ready, day } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const nights = $derived(guide.figures?.nights);
    const variability = $derived(summary?.signals.find(({ metric }) => metric === 'hrv_rmssd'));

    /** The signals in reading order, as the summary found them. */
    const signals = $derived(
        GUIDE_METRICS.map((metric) =>
            summary?.signals.find((signal) => signal.metric === metric.id)
        ).filter((signal) => signal !== undefined)
    );

    /** How often each signal is written, in words; a placeholder for each before any export. */
    const rhythm = $derived(
        blank
            ? GUIDE_METRICS.map((metric) => ({
                  metric: metric.id,
                  label: metricLabel(metric.id).toLowerCase(),
                  every: null as string | null,
              }))
            : signals
                  .filter((signal) => signal.everySeconds !== null)
                  .map((signal) => ({
                      metric: signal.metric,
                      label: metricLabel(signal.metric).toLowerCase(),
                      every: formatEvery(signal.everySeconds!) as string | null,
                  }))
    );

    const readings = guide.ofDay((date) => getDayReadings('garmin', date));
    const dayReadings = $derived(readings.value);

    /** The half hour shown first: the reader's own once a day is read, the invented one before. */
    const ownRhythm = $derived(ready && dayReadings.length > 0);
    const rhythmFrom = $derived(ownRhythm ? rhythmStart(dayReadings) : 480);
    const rhythmShown = $derived(
        (ownRhythm ? rhythmRows(dayReadings, rhythmFrom) : EXAMPLE_RHYTHM).map((row) => ({
            ...row,
            unit: metricUnit(row.id),
            every: ownRhythm
                ? (rhythm.find((part) => part.metric === row.id)?.every ?? null)
                : EXAMPLE_EVERY[row.id],
        }))
    );
</script>

<GuideShell
    {guide}
    steps={STEPS}
    unit={{ one: 'reading', many: 'readings' }}
    sample="an invented watch"
>
    {#snippet lede()}
        A Garmin watch takes your pulse every few minutes, night and day as long as it is on your
        wrist, and writes your breathing and a stress score beside it. Years of it, in the export.
    {/snippet}

    <GuideStep id="health-rhythms">
        <div class="guide-prose">
            <p>
                On the wrist, the watch writes three signals: the heart rate in beats a minute, the
                breathing in breaths a minute, and a stress score. It doesn't write them together.
                Each has its own rhythm{#if blank || (ready && rhythm.length > 0)}: here, {#each rhythm as part, index (part.metric)}{index ===
                        0
                            ? ''
                            : index === rhythm.length - 1
                              ? ' and '
                              : ', '}{part.label}
                        <GuideValue value={part.every} />{/each}{/if}. Half an hour of them, one dot
                per reading, looks like this:
            </p>
        </div>

        <GuideFigure
            caption={ownRhythm && day
                ? `Half an hour of ${formatDay(day)}, from ${clock(rhythmFrom)}. It follows the day picked further down.`
                : 'An invented half hour.'}
            example
            bare
        >
            <RhythmDots
                rows={rhythmShown}
                start={rhythmFrom}
                length={RHYTHM_MINUTES}
                label="Half an hour of readings, one row per signal"
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Stress is the one signal that isn't measured. While you are still, the watch times
                the gaps between heartbeats: at rest they vary from beat to beat, under stress they
                are as even as a metronome's. Garmin makes a score from 0 to 100 out of that, with a
                formula of its own, and gives none while you move.
            </p>
        </div>

        <GuideFigure
            caption="Invented beats, the gaps between them in milliseconds: the export holds only the score."
            example
            bare
        >
            <HeartbeatRows />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                In the export, these readings are spread over thousands of binary <code>.fit</code>
                files, which no text editor opens. Decoded, a few minutes of one look like this:
            </p>
        </div>

        <JsonListing
            lines={monitoringListing}
            label="A few minutes of a monitoring file, decoded"
        />
    </GuideStep>

    <GuideStep id="health-nights">
        <div class="guide-prose">
            <p>
                The nights are apart, in a file whose name ends in <code>_sleepData.json</code>. It
                has the time you fell asleep, the time you woke up, and how many minutes of each
                night were deep, light and REM sleep{#if blank || (ready && nights && nights.nights > 0)}:
                    <GuideValue value={() => nights!.nights.toLocaleString()} />
                    {plural(nights?.nights, 'night', 'nights')} here{#if blank || nights!.medianSlept !== null},
                        half of them with more than
                        <GuideValue value={() => formatHoursMinutes(nights!.medianSlept! * 60)} /> of
                        sleep{/if}{/if}. It does not have which minutes: Garmin’s app draws the
                stages over the night, and the export only keeps their totals.
            </p>
            <p>
                Recent watches add a figure that is only taken at night, the heart rate variability.
                It comes from the same gaps between heartbeats as the stress score, written down in
                milliseconds this time: how much one gap differs from the next, averaged over five
                minutes. The usual name for it is RMSSD{#if blank || (ready && variability)}, and it
                    is about
                    <GuideValue
                        value={() => `${Math.round(variability!.median).toLocaleString()} ms`}
                    />
                    here{/if}.
            </p>
        </div>

        <OneNight
            source="garmin"
            example={EXAMPLE_PLAIN_NIGHT}
            caption="A single bar, since the export does not say when each stage came."
        />
    </GuideStep>

    <GuideStep id="health-days">
        <SignalDays source="garmin">
            {#snippet opening()}Half an hour is a start. Here is{/snippet}
            {#snippet gap()}
                Where the watch wrote nothing, off the wrist or charging, the curve stops.
            {/snippet}
        </SignalDays>
    </GuideStep>
</GuideShell>
