<script lang="ts">
    import SignalRaster from '#lib/components/visualizations/SignalRaster.svelte';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import MeasureToggle, {
        type MeasureOption,
    } from '#lib/components/visualizations/MeasureToggle.svelte';
    import {
        getHealthMetrics,
        getHealthSlots,
        SLOT_MINUTES,
        type HealthMetricSummary,
    } from '#lib/data/queries/healthQueries.ts';
    import {
        getSleepSlots,
        getSleepSummary,
        type SleepSummary,
    } from '#lib/data/queries/sleepQueries.ts';
    import {
        buildSignalGrid,
        type ColorStop,
        type SignalGrid,
    } from '#lib/visualizations/signalGrid.ts';
    import { RAMP, rampFor } from '#lib/visualizations/healthRamp.ts';
    import { sleepStops } from '#lib/visualizations/sleepColors.ts';
    import { HEALTH_METRICS } from '#lib/types/health.ts';
    import { SLEEP_STAGES } from '#lib/types/sleep.ts';
    import { formatHoursMinutes } from '#lib/utils/duration.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { Reading } from '#lib/stores/reading.svelte.ts';

    let chartWidth = $state(0);
    let chartHeight = $state(0);
    let raster = $state<ReturnType<typeof SignalRaster> | null>(null);

    const module = moduleById('health');
    const dbReady = $derived(dataStore.loaded.health && !dataStore.isLoading);
    /** The nights' place in the toggle, next to the signals. */
    const SLEEP = 'sleep';

    /**
     * One raster, every reading of a signal: a column per day, a row per slot of
     * the day, the reading as its colour. The nights are drawn on the same one,
     * their stage in place of a reading.
     */
    const signals = new Reading<{ metrics: HealthMetricSummary[]; sleep: SleepSummary | null }>({
        empty: { metrics: [], sleep: null },
        wanted: () => (dbReady ? 'signals' : null),
        read: async () => {
            const [metrics, sleep] = await Promise.all([getHealthMetrics(), getSleepSummary()]);
            return { metrics, sleep };
        },
    });
    const summaries = $derived(signals.value.metrics);
    const sleep = $derived(signals.value.sleep);

    /**
     * The metrics that are actually in the table, in HEALTH_METRICS order —
     * which is reading order, not the volume order the query would give.
     */
    const available = $derived(
        HEALTH_METRICS.map((m) => summaries.find((s) => s.metric === m.id)).filter(
            (s): s is HealthMetricSummary => s !== undefined
        )
    );

    let picked = $state<string | null>(null);
    /** The signal on screen: the one picked, or the first there is. */
    const metric = $derived(picked ?? available[0]?.metric ?? (sleep ? SLEEP : null));
    const asleep = $derived(metric === SLEEP);

    /** The readings of the signal on screen, null while they are being read. */
    const slots = new Reading<{ metric: string; grid: SignalGrid } | null>({
        empty: null,
        wanted: () => metric,
        read: async () => {
            const read = metric!;
            return {
                metric: read,
                grid: buildSignalGrid(
                    await (read === SLEEP ? getSleepSlots() : getHealthSlots(read)),
                    SLOT_MINUTES
                ),
            };
        },
    });
    const grid = $derived(slots.value?.metric === metric ? slots.value.grid : null);

    const current = $derived(summaries.find((s) => s.metric === metric) ?? null);

    const labelOf = (id: string) =>
        id === SLEEP ? 'Sleep' : (HEALTH_METRICS.find((m) => m.id === id)?.label ?? id);
    const unitOf = (id: string) => HEALTH_METRICS.find((m) => m.id === id)?.unit ?? '';

    const sleepHint = $derived(
        sleep
            ? `${sleep.nights.toLocaleString()} nights · ${sleep.firstDay} → ${sleep.lastDay}` +
                  (sleep.medianSlept === null
                      ? ''
                      : ` · median ${formatHoursMinutes(sleep.medianSlept * 60)} asleep`)
            : ''
    );

    const options = $derived<MeasureOption[]>([
        ...available.map((s) => ({
            key: s.metric,
            label: labelOf(s.metric),
            hint: `${s.readings.toLocaleString()} readings · ${s.firstDay} → ${s.lastDay} · p5 ${Math.round(s.low)}, median ${Math.round(s.median)}, p95 ${Math.round(s.high)} ${unitOf(s.metric)}`.trim(),
        })),
        ...(sleep ? [{ key: SLEEP, label: labelOf(SLEEP), hint: sleepHint }] : []),
    ]);

    /** The current signal's own ramp — see `rampFor` — or a colour per stage. */
    const stops = $derived.by<ColorStop[]>(() => {
        if (asleep) return sleepStops();
        if (current) return rampFor(current);
        return [
            { value: 0, color: RAMP[0] },
            { value: 1, color: RAMP[5] },
        ];
    });

    const formatValue = $derived(
        asleep
            ? (v: number) => SLEEP_STAGES[Math.round(v)].label
            : (v: number) => `${Math.round(v * 10) / 10} ${unitOf(metric ?? '')}`.trim()
    );

    /**
     * What each tile of the legend stands for, on hover.
     *
     * A tile is a band of the ramp: from the value its colour is reached at to
     * the next one's. They are all drawn the same width even though the last
     * covers far more ground than the others — the range says so, and a tile
     * stretched to its share of the scale made the legend look broken.
     */
    const tileRanges = $derived(
        stops.map((stop, i) => {
            const unit = unitOf(metric ?? '');
            const suffix = unit ? ` ${unit}` : '';
            const next = stops[i + 1];
            return next
                ? `${Math.round(stop.value)}–${Math.round(next.value)}${suffix}`
                : `${Math.round(stop.value)}${suffix} and up`;
        })
    );

    /** What the colours mean, in a sentence — the legend's tooltip. */
    const scaleSummary = $derived.by(() => {
        const unit = unitOf(metric ?? '');
        const suffix = unit ? ` ${unit}` : '';
        const top = stops.length > RAMP.length ? '99.5th' : '95th';
        return (
            `Colour is the reading itself: ${Math.round(stops[0].value)}${suffix} at the blue end, ` +
            `${Math.round(stops[stops.length - 1].value)}${suffix} and up at the far one. The two ends ` +
            `are this signal's own 5th and ${top} percentiles — the lowest and highest readings would ` +
            `hand the whole scale to a handful of them. Hover a tile for the range it stands for.`
        );
    });

    /** Cells holding a reading, against every cell between the two ends. */
    const coverage = $derived(
        grid?.dayCount ? grid.filled / (grid.dayCount * grid.slotsPerDay) : 0
    );
</script>

<div class="page">
    {#if !dbReady}
        <ModuleEmptyState {module} />
    {:else if signals.failed}
        <p class="empty">Your health data couldn’t be read.</p>
    {:else if metric === null}
        <p class="empty">Reading your health data…</p>
    {:else}
        <MeasureToggle
            {options}
            value={metric ?? ''}
            label="Signal"
            onChange={(key) => (picked = key)}
        />

        {#if current || asleep}
            <div class="bar">
                {#if asleep}
                    <span class="scale stages">
                        {#each sleep?.stages ?? [] as stage (stage)}
                            <span>
                                <i style:background={stops[stage].color}></i>{SLEEP_STAGES[stage]
                                    .label}
                            </span>
                        {/each}
                    </span>
                {:else}
                    <span class="scale" title={scaleSummary}>
                        {#each stops as stop, i (stop.value)}
                            <b>{Math.round(stop.value)}</b>
                            <i style:background={stop.color} title={tileRanges[i]}></i>
                        {/each}
                        {unitOf(metric)}
                    </span>
                {/if}
                {#if grid}
                    <span>
                        {grid.dayCount.toLocaleString()} days × {grid.slotsPerDay} slots of
                        {SLOT_MINUTES} min · {Math.round(coverage * 100)}% recorded
                    </span>
                {/if}
                <button type="button" onclick={() => raster?.reset()}>Reset zoom</button>
            </div>
        {/if}

        <div class="chart" bind:clientWidth={chartWidth} bind:clientHeight={chartHeight}>
            {#if slots.failed}
                <p class="empty">These readings couldn’t be read.</p>
            {:else if !grid}
                <p class="empty">Loading {labelOf(metric ?? '')}…</p>
            {:else if chartWidth > 0 && chartHeight > 0 && grid.dayCount > 0}
                <SignalRaster
                    bind:this={raster}
                    {grid}
                    {stops}
                    width={chartWidth}
                    height={chartHeight}
                    label={`${labelOf(metric)} ${unitOf(metric)}`.trim()}
                    {formatValue}
                />
            {/if}
        </div>

        <p class="note">
            Drag under the grid to zoom into a span of days, or to the left of it for a range of
            hours. The strips count what is in view: below, one bar per day; on the left, the shape
            of a day.
            {#if asleep}
                A column is a day from midnight to midnight, so a night starts at the foot of one
                and ends at the top of the next. Colour is the stage. Garmin’s own export gives the
                hours of a night and not when each stage came, so its nights are a single colour;
                Apple Health has the stages, those of a Garmin included when Garmin Connect shares
                them with it.
            {:else}
                Colour is the reading itself, on the scale above. Hovering a cell reads the value
                off it; hovering a tile of the scale gives the range that tile stands for.
            {/if}
        </p>
    {/if}
</div>

<style>
    .page {
        padding: 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        color: hsl(var(--foreground));
        background: var(--bg-primary, hsl(var(--background)));
        min-height: 100%;
    }

    .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 1rem;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .scale {
        display: flex;
        align-items: center;
        gap: 0.25rem;
    }

    /* A tick before each tile: the value its colour is reached at, which is
       also where the tile's own range starts. */
    .scale b {
        font-weight: 400;
        font-variant-numeric: tabular-nums;
    }

    /* Every tile the same width, the last one included: it covers more of the
       scale than the others, and its tooltip is where that is said. Sizing it
       to its share drew a legend that read as broken. */
    .scale i {
        width: 1.4rem;
        height: 0.55rem;
    }

    .stages {
        gap: 0.9rem;
    }

    .stages span {
        display: flex;
        align-items: center;
        gap: 0.35rem;
    }

    .bar button {
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-sm);
        padding: 0.15rem 0.45rem;
        font: inherit;
        font-size: var(--text-label);
        color: inherit;
        background: transparent;
        cursor: pointer;
    }

    .chart {
        height: 62vh;
        min-height: 22rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
        overflow: hidden;
    }

    .empty,
    .note {
        font-size: var(--text-label);
        line-height: 1.4;
        margin: 0;
        color: hsl(var(--muted-foreground));
    }
</style>
