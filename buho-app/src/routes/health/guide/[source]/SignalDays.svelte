<script lang="ts">
    import type { Snippet } from 'svelte';
    import { resolve } from '$app/paths';
    import DayCurves from '#lib/components/guide/DayCurves.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import DayStrip from '#lib/components/guide/DayStrip.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import ShowDay from '#lib/components/guide/ShowDay.svelte';
    import MeasureToggle, {
        type MeasureOption,
    } from '#lib/components/visualizations/MeasureToggle.svelte';
    import SignalRaster from '#lib/components/visualizations/SignalRaster.svelte';
    import {
        getDayReadings,
        getHeartExtremes,
        type HeartExtremes,
    } from '#lib/data/queries/healthGuideQueries.ts';
    import {
        getHealthMetrics,
        getHealthSlots,
        SLOT_MINUTES,
        type HealthMetricSummary,
    } from '#lib/data/queries/healthQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { formatDay } from '#lib/utils/dates.ts';
    import {
        GUIDE_METRICS,
        dayCurves,
        metricLabel,
        metricUnit,
        slotAverages,
    } from '#lib/visualizations/healthGuide.ts';
    import { rampFor } from '#lib/visualizations/healthRamp.ts';
    import { buildSignalGrid, type SignalGrid } from '#lib/visualizations/signalGrid.ts';

    /**
     * From one day to years, whoever took the readings: one day as a curve, the
     * same day as a strip of colour, and every day side by side. The last part of
     * each health guide.
     */
    interface Props {
        source: string;
        /** What brings the reader to a whole day, up to its name. */
        opening: Snippet;
        /** What a break in the curve is. */
        gap: Snippet;
        /** Said by an export with nights and not a single heartbeat. */
        empty?: string;
    }

    let { source, opening, gap, empty }: Props = $props();

    const { guide } = getGuideContext();
    const { blank, ready, day, days } = $derived(guide);

    const summary = guide.alongside<{
        metrics: HealthMetricSummary[];
        extremes: HeartExtremes | null;
    }>(
        { metrics: [], extremes: null },
        () => 'signals',
        async (range) => {
            const [metrics, extremes] = await Promise.all([
                getHealthMetrics(range, source),
                getHeartExtremes(source, range),
            ]);
            return { metrics, extremes };
        }
    );
    const metrics = $derived(summary.value.metrics);
    const extremes = $derived(summary.value.extremes);

    let metric = $state('heart_rate');

    const readings = guide.ofDay((date) => getDayReadings(source, date));
    const curve = $derived(dayCurves(readings.value).filter((one) => one.id === metric));
    const slots = $derived(slotAverages(readings.value, metric, SLOT_MINUTES));

    const grids = guide.alongside<SignalGrid | null>(
        null,
        () => metric,
        async (range) => buildSignalGrid(await getHealthSlots(metric, range, source), SLOT_MINUTES)
    );
    const grid = $derived(grids.value);

    const metricOptions = $derived<MeasureOption[]>(
        GUIDE_METRICS.filter((option) => metrics.some((m) => m.metric === option.id)).map(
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

<div class="guide-prose">
    <p>
        {@render opening()} a whole day of {metricLabel(metric).toLowerCase()}, every reading joined
        to the next, as a curve{#if blank || (ready && day && curve.length > 0)}:
            <GuideValue value={() => (curve[0]?.points.length ?? 0).toLocaleString()} />
            readings on
            <GuideValue value={() => formatDay(day!)} />{/if}. {@render gap()}
    </p>
</div>

<GuideFigure
    id="health-day"
    caption="Midnight to midnight, one signal at a time."
    ready={curve.length > 0}
    {empty}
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
        A curve takes room, and a day is only one day. Paint each reading as a colour instead of a
        height, blue for the lowest and red for the highest, and the same day becomes a thin strip,
        five minutes to a band of colour.
    </p>
</div>

<GuideFigure
    caption="The same day, averaged over five minutes. Blank is a time without a reading."
    ready={slots.length > 0 && stops.length > 0}
    {empty}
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
        Stand the strip on its end, midnight at the top, and set every day beside the one before{#if blank || (ready && summary)}:
            <GuideValue value={() => days.length.toLocaleString()} /> days here{/if}. Years fit in
        one picture, and a day that stands out can be found in it, then read as a curve again.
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
    {empty}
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

<style>
    .raster {
        width: 100%;
        min-height: 420px;
    }
</style>
