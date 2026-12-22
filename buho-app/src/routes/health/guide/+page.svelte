<script lang="ts">
    import { resolve } from '$app/paths';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import {
        getDayReadings,
        getHealthDays,
        getHealthSummary,
        getHeartExtremes,
    } from '#lib/data/queries/healthGuideQueries.ts';
    import {
        getHealthMetrics,
        getHealthSlots,
        SLOT_MINUTES,
    } from '#lib/data/queries/healthQueries.ts';
    import { HEALTH_METRICS } from '#lib/types/health.ts';
    import { clock, formatDay } from '#lib/utils/dates.ts';
    import {
        EXAMPLE_EVERY,
        EXAMPLE_RHYTHM,
        RHYTHM_MINUTES,
        dayCurves,
        formatEvery,
        metricLabel,
        metricUnit,
        monitoringListing,
        rhythmRows,
        rhythmStart,
        slotAverages,
    } from '#lib/visualizations/healthGuide.ts';
    import { rampFor } from '#lib/visualizations/healthRamp.ts';
    import { buildSignalGrid, type SignalGrid } from '#lib/visualizations/signalGrid.ts';

    import DayCurves from '#lib/components/guide/DayCurves.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import DayStrip from '#lib/components/guide/DayStrip.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import ShowDay from '#lib/components/guide/ShowDay.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import HeartbeatRows from '#lib/components/guide/HeartbeatRows.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RhythmDots from '#lib/components/guide/RhythmDots.svelte';
    import MeasureToggle, {
        type MeasureOption,
    } from '#lib/components/visualizations/MeasureToggle.svelte';
    import SignalRaster from '#lib/components/visualizations/SignalRaster.svelte';

    /**
     * What a Garmin watch writes about the heart, stress and breathing, told
     * one idea at a time: the three signals and the rhythm each is written at,
     * shown on half an hour of the reader's own readings, and how the stress
     * score is made; then one day as a curve, the same day as a strip of
     * colour, and every day side by side.
     */

    const STEPS = [
        { id: 'health-rhythms', title: 'Three signals' },
        { id: 'health-days', title: 'From one day to years' },
    ];

    const guide = new Guide({
        module: 'health',
        source: 'garmin',
        rows: 'readings',
        read: (range) => ({
            summary: getHealthSummary(range),
            history: getHealthDays(),
            metrics: getHealthMetrics(range),
            extremes: getHeartExtremes(range),
        }),
        holds: ({ summary }) => summary.signals.length > 0,
    });
    const { blank, ready, day, days } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const metrics = $derived(guide.figures?.metrics ?? []);
    const extremes = $derived(guide.figures?.extremes);

    /** The signals in reading order, as the summary found them. */
    const signals = $derived(
        HEALTH_METRICS.map((metric) =>
            summary?.signals.find((signal) => signal.metric === metric.id)
        ).filter((signal) => signal !== undefined)
    );

    /** How often each signal is written, in words; a placeholder for each before any export. */
    const rhythm = $derived(
        blank
            ? HEALTH_METRICS.map((metric) => ({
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

    /* --- one day: its half hour, its curve, its strip ------------------------------ */

    const readings = guide.ofDay(getDayReadings);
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

    let metric = $state('heart_rate');
    const curve = $derived(dayCurves(dayReadings).filter((one) => one.id === metric));
    const slots = $derived(slotAverages(dayReadings, metric, SLOT_MINUTES));

    /* --- every day ------------------------------------------------------------- */

    const grids = guide.alongside<SignalGrid | null>(
        null,
        () => metric,
        async (range) => buildSignalGrid(await getHealthSlots(metric, range), SLOT_MINUTES)
    );
    const grid = $derived(grids.value);

    const metricOptions = $derived<MeasureOption[]>(
        HEALTH_METRICS.filter((option) => metrics.some((m) => m.metric === option.id)).map(
            (option) => ({ key: option.id, label: option.label })
        )
    );
    const current = $derived(metrics.find((m) => m.metric === metric) ?? null);
    const stops = $derived(current ? rampFor(current) : []);

    let rasterWidth = $state(0);

    const value = (n: number) => (Math.round(n * 10) / 10).toLocaleString();
    const withUnit = (n: number) => `${value(n)} ${metricUnit(metric)}`.trim();
</script>

{#snippet metricToggle()}
    {#if metricOptions.length > 1}
        <MeasureToggle
            options={metricOptions}
            label="Signal"
            value={metric}
            onChange={(key) => (metric = key)}
        />
    {/if}
{/snippet}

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

    <GuideStep id="health-days">
        <div class="guide-prose">
            <p>
                Half an hour is a start. Take a whole day of {metricLabel(metric).toLowerCase()} now,
                every reading joined to the next, as a curve{#if blank || (ready && day && curve.length > 0)}:
                    <GuideValue value={() => (curve[0]?.points.length ?? 0).toLocaleString()} />
                    readings on
                    <GuideValue value={() => formatDay(day!)} />{/if}. Where the watch wrote
                nothing, off the wrist or charging, the curve stops.
            </p>
        </div>

        <GuideFigure
            id="health-day"
            caption="Midnight to midnight, one signal at a time."
            ready={curve.length > 0}
            placeholderHeight={150}
            controls={metricToggle}
            bare
        >
            {#if day}
                <DayPicker />
                <DayCurves curves={curve} label="{metricLabel(metric)} on {formatDay(day)}" />
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A curve takes room, and a day is only one day. Paint each reading as a colour
                instead of a height, blue for the lowest and red for the highest, and the same day
                becomes a thin strip, five minutes to a band of colour.
            </p>
        </div>

        <GuideFigure
            caption="The same day, averaged over five minutes. Blank is the watch off your wrist."
            ready={slots.length > 0 && stops.length > 0}
            placeholderHeight={90}
            bare
        >
            <DayStrip
                {slots}
                slotMinutes={SLOT_MINUTES}
                {stops}
                label="{metricLabel(metric)} on {day ? formatDay(day) : ''}, as colour"
                formatValue={withUnit}
            />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Stand the strip on its end, midnight at the top, and set every day beside the one
                before{#if blank || (ready && summary)}:
                    <GuideValue value={() => days.length.toLocaleString()} /> days here{/if}. Years
                fit in one picture, and a day that stands out can be found in it, then read as a
                curve again.
                {#if blank || (ready && extremes)}
                    The highest heart rate of the export is on one of those days:
                    <GuideValue value={() => value(extremes!.high)} /> bpm, on
                    <GuideValue value={() => formatDay(extremes!.highAt)} />
                    at <GuideValue value={() => extremes!.highAt.slice(11, 16)} />.
                    {#if ready && extremes}
                        <ShowDay
                            date={extremes.highAt.slice(0, 10)}
                            onShow={() => (metric = 'heart_rate')}
                        />
                    {/if}
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One column per day, midnight at the top. Drag under the grid to zoom into some days, beside it into some hours."
            ready={grid !== null && grid.dayCount > 0 && stops.length > 0}
            placeholderHeight={420}
            bare
        >
            <div class="raster" bind:clientWidth={rasterWidth}>
                {#if grid && rasterWidth > 0}
                    <SignalRaster
                        {grid}
                        {stops}
                        width={rasterWidth}
                        height={420}
                        label="{metricLabel(metric)} {metricUnit(metric)}"
                        formatValue={withUnit}
                    />
                {/if}
            </div>
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/health/explore')}>Open the Explorer</a>
        </div>
    </GuideStep>
</GuideShell>

<style>
    .raster {
        width: 100%;
        min-height: 420px;
    }
</style>
