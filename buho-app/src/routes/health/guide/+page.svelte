<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuidePeriodPicker from '#lib/components/guide/GuidePeriodPicker.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import DayCurves from '#lib/components/guide/DayCurves.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import DayStrip from '#lib/components/guide/DayStrip.svelte';
    import HeartbeatRows from '#lib/components/guide/HeartbeatRows.svelte';
    import RhythmDots from '#lib/components/guide/RhythmDots.svelte';
    import SignalRaster from '#lib/components/visualizations/SignalRaster.svelte';
    import MeasureToggle, {
        type MeasureOption,
    } from '#lib/components/visualizations/MeasureToggle.svelte';

    import {
        getDayReadings,
        getHealthDays,
        getHealthSummary,
        getHeartExtremes,
        type DayReading,
        type HealthDay,
        type HealthSummary,
        type HeartExtremes,
    } from '#lib/data/queries/healthGuideQueries.ts';
    import {
        getHealthMetrics,
        getHealthSlots,
        SLOT_MINUTES,
        type HealthMetricSummary,
    } from '#lib/data/queries/healthQueries.ts';
    import { buildSignalGrid, type SignalGrid } from '#lib/visualizations/signalGrid.ts';
    import { rampFor } from '#lib/visualizations/healthRamp.ts';
    import { HEALTH_METRICS } from '#lib/types/health.ts';
    import {
        EXAMPLE_EVERY,
        EXAMPLE_RHYTHM,
        RHYTHM_MINUTES,
        clock,
        dayCurves,
        focusDay,
        formatEvery,
        metricLabel,
        metricUnit,
        monitoringListing,
        rhythmRows,
        rhythmStart,
        slotAverages,
    } from '#lib/visualizations/healthGuide.ts';

    /**
     * What a Garmin watch writes about the heart, stress and breathing, told
     * one idea at a time: the three signals and the rhythm each is written at,
     * shown on half an hour of the reader's own readings, and how the stress
     * score is made; then one day as a curve, the same day as a strip of
     * colour, and every day side by side.
     *
     * Every sentence holds for any export and is rendered on the server. The
     * figures and the values inside the sentences come from the reader's export
     * once there is one; before that, an invented half hour and placeholders
     * hold their places. It describes the data and draws no conclusion about
     * the person's health.
     */

    const STEPS = [
        { id: 'health-rhythms', title: 'Three signals' },
        { id: 'health-days', title: 'From one day to years' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Heart rate, stress and breathing in a Garmin export';
    const DESCRIPTION =
        'What a Garmin watch writes about your heart rate, stress and breathing, every few minutes of every day it was worn, and how its stress score is made.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/health/guide`,
        about: { '@type': 'Thing', name: 'Garmin Connect data export' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.health && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('health'));

    let sampling = $state(false);

    async function loadSample() {
        sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo('health');
        } finally {
            sampling = false;
        }
    }

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<HealthSummary | null>(null);
    /** Every day of the export; `days` are the ones in the window. */
    let history = $state.raw<HealthDay[]>([]);
    const amounts = $derived(history.map((day) => ({ date: day.date, value: day.readings })));
    const days = $derived(period.within(history));
    let metrics = $state.raw<HealthMetricSummary[]>([]);
    let extremes = $state<HeartExtremes | null>(null);

    let readFor: string | null = null;
    $effect(() => {
        const { key, range } = period;
        if (!hasData) {
            readFor = null;
            loaded = false;
            period.clear();
            return;
        }
        if (readFor === key) return;
        readFor = key;
        (async () => {
            const read = await Promise.all([
                getHealthSummary(range),
                getHealthDays(),
                getHealthMetrics(range),
                getHeartExtremes(range),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [summary, history, metrics, extremes] = read;
            loaded = true;
        })();
    });

    const ready = $derived(hasData && loaded && (summary?.signals.length ?? 0) > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData || !loaded);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : loaded && !ready
              ? 'Nothing in the period picked above.'
              : 'Reading your export…'
    );
    const sampleOffer = $derived(hasData ? undefined : loadSample);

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

    const dayList = $derived(days.map((day) => day.date));
    let picked = $state<string | null>(null);
    const day = $derived(picked && dayList.includes(picked) ? picked : focusDay(days));

    let dayReadings = $state.raw<DayReading[]>([]);
    let readingsFor: string | null = null;
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            readingsFor = null;
            dayReadings = [];
            return;
        }
        if (current === readingsFor) return;
        readingsFor = current;
        getDayReadings(current).then((rows) => {
            if (readingsFor === current) dayReadings = rows;
        });
    });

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

    function showDay(stamp: string) {
        picked = stamp.slice(0, 10);
        metric = 'heart_rate';
        document.getElementById('health-curve')?.scrollIntoView({ behavior: 'smooth' });
    }

    /* --- every day ------------------------------------------------------------- */

    let grid = $state.raw<SignalGrid | null>(null);
    let gridFor: string | null = null;
    $effect(() => {
        const range = period.range;
        const current = ready ? `${metric}|${period.key}` : null;
        if (!current) {
            gridFor = null;
            grid = null;
            return;
        }
        if (current === gridFor) return;
        gridFor = current;
        getHealthSlots(metric, range).then((rows) => {
            if (gridFor === current) grid = buildSignalGrid(rows, SLOT_MINUTES);
        });
    });

    const metricOptions = $derived<MeasureOption[]>(
        HEALTH_METRICS.filter((option) => metrics.some((m) => m.metric === option.id)).map(
            (option) => ({ key: option.id, label: option.label })
        )
    );
    const current = $derived(metrics.find((m) => m.metric === metric) ?? null);
    const stops = $derived(current ? rampFor(current) : []);

    let rasterWidth = $state(0);

    /* --- wording --------------------------------------------------------------------- */

    function formatDay(date: string): string {
        const parsed = new Date(`${date}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) return date;
        return parsed.toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    }

    const value = (n: number) => (Math.round(n * 10) / 10).toLocaleString();
    const withUnit = (n: number) => `${value(n)} ${metricUnit(metric)}`.trim();
</script>

<Seo
    title="Garmin heart rate, stress and breathing, explained — Buho"
    description={DESCRIPTION}
    jsonLd={articleLd}
/>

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

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Health guide" source="garmin" title={TITLE}>
        {#snippet lede()}
            <p>
                A Garmin watch takes your pulse every few minutes, night and day as long as it is on
                your wrist, and writes your breathing and a stress score beside it. Years of it, in
                the export. Let's explore what's in it.
            </p>
        {/snippet}
        <GuidePeriodPicker
            {period}
            days={amounts}
            unit={{ one: 'reading', many: 'readings' }}
            sample={sample ? 'an invented watch' : undefined}
            trackId="health-guide"
        />
    </GuideHero>

    <GuideStep {...step('health-rhythms')}>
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
            ready={true}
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
            ready={true}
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

    <GuideStep {...step('health-days')}>
        <div class="guide-prose">
            <p>
                Half an hour is a start. Take a whole day of {metricLabel(metric).toLowerCase()} now,
                every reading joined to the next, as a curve{#if blank || (ready && day && curve.length > 0)}:
                    <GuideValue
                        value={blank ? null : (curve[0]?.points.length ?? 0).toLocaleString()}
                    />
                    readings on
                    <GuideValue value={blank ? null : formatDay(day!)} />{/if}. Where the watch
                wrote nothing, off the wrist or charging, the curve stops.
            </p>
        </div>

        <GuideFigure
            caption="Midnight to midnight, one signal at a time."
            ready={ready && day !== null && curve.length > 0}
            {placeholder}
            placeholderHeight={150}
            onSample={sampleOffer}
            {sampling}
            controls={metricToggle}
            bare
        >
            <div id="health-curve">
                {#if day}
                    <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                    <DayCurves curves={curve} label="{metricLabel(metric)} on {formatDay(day)}" />
                {/if}
            </div>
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
            ready={ready && day !== null && slots.length > 0 && stops.length > 0}
            {placeholder}
            placeholderHeight={90}
            onSample={sampleOffer}
            {sampling}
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
                    <GuideValue value={blank ? null : summary!.days.toLocaleString()} /> days here{/if}.
                Years fit in one picture, and a day that stands out can be found in it, then read as
                a curve again.
                {#if blank || (ready && extremes)}
                    The highest heart rate of the export is on one of those days:
                    <GuideValue value={blank ? null : value(extremes!.high)} /> bpm, on
                    <GuideValue value={blank ? null : formatDay(extremes!.highAt.slice(0, 10))} />
                    at <GuideValue value={blank ? null : extremes!.highAt.slice(11, 16)} />.
                    {#if ready && extremes}
                        <button
                            type="button"
                            class="show-day"
                            onclick={() => extremes && showDay(extremes.highAt)}
                        >
                            Show that day
                        </button>
                    {/if}
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="One column per day, midnight at the top. Drag under the grid to zoom into some days, beside it into some hours."
            ready={ready && grid !== null && grid.dayCount > 0 && stops.length > 0}
            {placeholder}
            placeholderHeight={420}
            onSample={sampleOffer}
            {sampling}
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
</GuideArticle>

<style>
    .raster {
        width: 100%;
        min-height: 420px;
    }

    .show-day {
        margin-left: 0.25rem;
        padding: 0.15rem 0.7rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
        vertical-align: middle;
    }

    .show-day:hover {
        border-color: var(--module-accent);
    }
</style>
