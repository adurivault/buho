<script lang="ts" generics="Point extends ExplorerPoint">
    import type { Snippet } from 'svelte';
    import type { ExplorerPoint } from '#lib/data/queries/points.ts';
    import type { Breakdown, Explorer } from '#lib/explorer/explorer.svelte.ts';
    import type { TooltipInfo } from '#lib/visualizations/constellation.ts';
    import { trackControl } from '#lib/analytics.ts';
    import LoadingOverlay from '#lib/components/LoadingOverlay.svelte';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import ClearFiltersButton from './ClearFiltersButton.svelte';
    import ConstellationChart from './ConstellationChart.svelte';
    import DimensionBars from './DimensionBars.svelte';
    import DimensionPie from './DimensionPie.svelte';
    import ExplorerIndicators, { type Indicator } from './ExplorerIndicators.svelte';
    import ExplorerPanel from './ExplorerPanel.svelte';
    import ExplorerPanels from './ExplorerPanels.svelte';
    import ExplorerSearch from './ExplorerSearch.svelte';
    import MeasureToggle from './MeasureToggle.svelte';
    import SearchLegend from './SearchLegend.svelte';

    /**
     * What every Explorer page looks like: the totals and the search across the
     * top, the constellation on the left, the module's own panels on the right,
     * the breakdowns along the bottom, a pie for the names and a small bar chart
     * for the numbers. The page brings the `Explorer`, the totals, how
     * a point reads, and the right half.
     */
    interface Props {
        explorer: Explorer<Point>;
        indicators: Indicator[];
        tooltip: (point: Point) => TooltipInfo;
        /** A picture on top of the tooltip. */
        tooltipPreview?: Snippet<[Point]>;
        onHover?: (point: Point | null) => void;
        /** ⌘/Ctrl+click on a point; returns whether it opened something. */
        onPointClick?: (point: Point) => boolean;
        /** What the search looks through; without it there is no search. */
        searchPlaceholder?: string;
        /** The breakdowns to show, when some have nothing to say. */
        breakdowns?: Breakdown<Point>[];
        /** Whether the measure can be picked at all. */
        measurable?: boolean;
        /** What the right half shows, as the handle that folds it names it. */
        rightName: string;
        /** Its width, any CSS length. */
        rightWidth?: string;
        right: Snippet;
    }

    let {
        explorer,
        indicators,
        tooltip,
        tooltipPreview,
        onHover,
        onPointClick,
        searchPlaceholder,
        breakdowns = explorer.breakdowns,
        measurable = true,
        rightName,
        rightWidth = 'calc((100% - 1rem) * 0.3125)',
        right: rightPanels,
    }: Props = $props();

    const module = $derived(explorer.module);
    const subject = $derived(module.label.toLowerCase());
    const vizId = $derived(`${module.id}-explorer`);

    let viewportHeight = $state(0);
    /** The breakdowns take a tenth of the screen, within what stays legible. */
    const breakdownSize = $derived(
        Math.max(56, Math.min(120, Math.round(viewportHeight * 0.1) - 20))
    );
</script>

<svelte:window bind:innerHeight={viewportHeight} />

<div class="explorer-page">
    {#if !explorer.hasData}
        <ModuleEmptyState {module} />
    {:else}
        <div class="header-bar">
            <ExplorerIndicators items={indicators} />
            <div class="header-tools">
                {#if explorer.filters.hasActiveFilters}
                    <ClearFiltersButton onclick={() => explorer.filters.clearAll()} />
                {:else if dataStore.isSample(module.id)}
                    <!-- The one thing a first look doesn't show. It gives its place
                         to the clear button at the first filter, so it takes no
                         height from the charts, coming or going. -->
                    <p class="gesture">Click or drag on a chart to filter the others.</p>
                {/if}
                {#if searchPlaceholder}
                    <ExplorerSearch
                        value={explorer.searchRaw}
                        onChange={(raw) => explorer.setSearch(raw)}
                        placeholder={searchPlaceholder}
                        onWarm={() => explorer.warmSearch()}
                    />
                {/if}
            </div>
        </div>

        <ExplorerPanels module={module.id} label="{module.label} explorer" {rightName} {rightWidth}>
            {#snippet left()}
                {#if explorer.status === 'ready'}
                    <ExplorerPanel label="Constellation">
                        {#snippet children({ width, height })}
                            <ConstellationChart
                                data={explorer.points}
                                matchVersion={explorer.matchVersion}
                                {width}
                                {height}
                                colorOf={explorer.colorOf}
                                colorCategories={explorer.colorCategories}
                                matchedColor={explorer.matchedColor}
                                barValue={explorer.measure.of}
                                formatTooltip={tooltip}
                                {tooltipPreview}
                                {onHover}
                                {onPointClick}
                                bind:viewTimeDomain={explorer.viewTimeDomain}
                                bind:viewHourDomain={explorer.viewHourDomain}
                            >
                                {#snippet legend()}
                                    <SearchLegend
                                        entries={explorer.searchLegend}
                                        countLabel={explorer.measures[0].label.toLowerCase()}
                                        colorByActive={explorer.colorByTerm}
                                        onToggleColorBy={() => explorer.toggleTermColor()}
                                        onRemove={(label) => explorer.removeTerm(label)}
                                        {vizId}
                                    />
                                {/snippet}
                            </ConstellationChart>
                        {/snippet}
                    </ExplorerPanel>
                {:else if explorer.status === 'failed'}
                    <p class="failed" role="alert">Your {subject} couldn’t be read.</p>
                {:else}
                    <div class="loading"><LoadingOverlay message="Reading your {subject}…" /></div>
                {/if}
            {/snippet}

            {#snippet right()}
                <div class="column">
                    {#if explorer.status === 'ready'}{@render rightPanels()}{/if}
                </div>
            {/snippet}
        </ExplorerPanels>

        {#if explorer.status === 'ready'}
            <section class="dimensions" aria-label="Dimension breakdowns">
                {#if measurable && explorer.measures.length > 1}
                    <MeasureToggle
                        options={explorer.measures}
                        value={explorer.measure.key}
                        onChange={(key) => {
                            trackControl(vizId, 'measure', key);
                            explorer.pickMeasure(key);
                        }}
                    />
                    <div class="divider" aria-hidden="true"></div>
                {/if}
                {#each breakdowns as dimension (dimension.key)}
                    {@const { key, label } = dimension}
                    {#if 'of' in dimension}
                        <DimensionBars
                            title={label}
                            filterKey={key}
                            histogram={explorer.histograms[key]}
                            format={dimension}
                            missingLabel={dimension.missing}
                            size={breakdownSize}
                            formatValue={explorer.measure.format}
                            range={explorer.range(key)}
                            onSelect={(range) => explorer.filter(key, range, 'bar')}
                            colors={explorer.colorBy === key
                                ? explorer.colorCategories.map(({ color }) => color)
                                : null}
                            onToggleColorBy={() => explorer.toggleColor(key)}
                        />
                    {:else}
                        <DimensionPie
                            title={label}
                            filterKey={key}
                            slices={explorer.slices[key]}
                            size={breakdownSize}
                            format={dimension.format}
                            formatValue={explorer.measure.format}
                            selectedValue={explorer.selected(key)}
                            onSelect={(value) => explorer.filter(key, value, 'pie')}
                            colorByActive={explorer.colorBy === key}
                            onToggleColorBy={() => explorer.toggleColor(key)}
                        />
                    {/if}
                {/each}
            </section>
        {/if}
    {/if}
</div>

<style>
    .explorer-page {
        height: 100%;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1rem;
        background: hsl(var(--background));
        color: hsl(var(--foreground));
    }

    .header-bar {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.65rem 1.25rem;
    }

    /* Flush right, so the search field holds still while the totals beside it
       shrink with every letter typed; the clear button comes and goes on its left. */
    .header-tools {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-width: 0;
    }

    .gesture {
        margin: 0;
        font-size: var(--text-small);
        line-height: 1.35;
        color: hsl(var(--muted-foreground));
        text-wrap: balance;
    }

    .loading {
        position: relative;
        min-height: 26rem;
    }

    .failed {
        align-self: center;
        margin: 0;
        text-align: center;
        color: hsl(var(--muted-foreground));
    }

    .column {
        min-width: 0;
        min-height: 0;
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }

    .dimensions {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem 1.25rem;
        padding: 0.75rem 1rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    .divider {
        align-self: stretch;
        flex: none;
        width: 1px;
        background: hsl(var(--border));
    }

    @media (max-width: 767px) {
        .header-tools {
            width: 100%;
        }
    }

    /* Stacked (cf. ExplorerPanels), the page scrolls. */
    @media (max-width: 1023px) {
        .explorer-page {
            height: auto;
            min-height: 100%;
        }
    }
</style>
