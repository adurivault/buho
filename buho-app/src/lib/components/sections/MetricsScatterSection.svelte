<script lang="ts" generics="Row">
    import type { DateRange } from '#lib/data/queries/common.ts';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import { metricsScatterChart, type Metric } from '#lib/visualizations/d3/metricScatter.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { listeningFilterStore } from '#lib/stores/listeningFilterStore.svelte.ts';
    import { trackControl } from '#lib/analytics.ts';

    interface Props {
        title: string;
        intro: string;
        /** Names the axes' controls in the usage counts. */
        control: string;
        /** Names the shared image. */
        shareName: string;
        load: (range: DateRange) => Promise<Row[]>;
        /** What a dot stands for. */
        name: (row: Row) => string;
        metrics: Metric<Row>[];
        /** The metrics the axes open on. */
        axes: [x: keyof Row, y: keyof Row];
    }

    let { title, intro, control, shareName, load, name, metrics, axes }: Props = $props();

    let rows = $state.raw<Row[] | null>(null);
    let failed = $state(false);
    const metricIndex = (key: keyof Row) => metrics.findIndex((metric) => metric.key === key);
    // svelte-ignore state_referenced_locally
    let picked = $state({ x: metricIndex(axes[0]), y: metricIndex(axes[1]) });
    let hostWidth = $state(0);
    const width = $derived(Math.max(900, Math.floor(hostWidth)));

    $effect(() => {
        void listeningFilterStore.rangeKey;
        if (dataStore.isLoading || !dataStore.loaded.listening) return;
        let current = true;
        load({ startDate: listeningFilterStore.startDate, endDate: listeningFilterStore.endDate })
            .then((next) => {
                if (current) [rows, failed] = [next, false];
            })
            .catch((error) => {
                console.error(`Failed to load "${title}":`, error);
                if (current) failed = true;
            });
        return () => (current = false);
    });

    const plot = $derived({
        data: rows ?? [],
        name,
        x: metrics[picked.x],
        y: metrics[picked.y],
        width,
        height: Math.max(680, Math.floor(width * 0.55)),
    });
</script>

<section class="guide-section py-8">
    <div class="text-content mb-6">
        <h2 class="text-2xl font-bold mb-2">{title}</h2>
        <p class="opacity-80 max-w-3xl">{intro}</p>
    </div>

    <div class="mb-4 grid gap-4 md:grid-cols-2">
        {#each ['x', 'y'] as const as axis (axis)}
            <label class="text-sm">
                <span class="mb-2 block opacity-80">{axis.toUpperCase()} axis</span>
                <select
                    class="w-full rounded-sm border border-surface-700 bg-surface-950 px-3 py-2"
                    bind:value={picked[axis]}
                    onchange={() =>
                        trackControl(control, `${axis}-axis`, String(metrics[picked[axis]].key))}
                >
                    {#each metrics as metric, i (metric.key)}
                        <option value={i}>{metric.label}</option>
                    {/each}
                </select>
            </label>
        {/each}
    </div>

    <div
        bind:clientWidth={hostWidth}
        class="chart-container bg-surface-900 rounded-md p-6 border border-surface-700 overflow-x-auto"
    >
        {#if rows && !failed}
            <ChartFrame chart={() => metricsScatterChart(plot)} share={{ name: shareName }} />
        {:else}
            <div class="w-full h-[680px] flex items-center justify-center opacity-50">
                {failed ? "This chart couldn't be drawn." : 'Loading…'}
            </div>
        {/if}
    </div>
</section>
