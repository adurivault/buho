<script lang="ts">
    import { trackControl, trackThrottled } from '#lib/analytics.ts';
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import LocationMap from '#lib/components/visualizations/LocationMap.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';
    import TreemapExplorer from '#lib/components/visualizations/TreemapExplorer.svelte';
    import {
        getPositionBasePoints,
        patchGeoAttributes,
        type PositionBasePoint,
    } from '#lib/data/queries/positionsQueries.ts';
    import { sourceLabel } from '#lib/data/sources/catalog.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer, YEAR } from '#lib/explorer/explorer.svelte.ts';
    import { geoEnrichment } from '#lib/stores/geoEnrichment.svelte.ts';
    import { formatAt } from '#lib/utils/dates.ts';
    import { formatDuration, formatDurationLong } from '#lib/utils/duration.ts';
    import type { MapBounds } from '#lib/visualizations/locationMapData.ts';
    import { ZONE_LEVELS } from '#lib/visualizations/positionsGuide.ts';
    import { buildPathHierarchy, pathRows } from '#lib/visualizations/treemapHierarchy.ts';

    /** The filter key of the map's viewport. */
    const MAP = 'map';

    /** What the right half shows: both read the same points. */
    const VIEWS = [
        { key: 'treemap', label: 'Treemap' },
        { key: 'map', label: 'Map' },
    ];
    let view = $state('map');

    /**
     * The map's viewport, once its panning ends. It filters the other views like
     * a selection would, while the map is the one shown.
     */
    let viewport = $state.raw<MapBounds | null>(null);

    const explorer = new Explorer<PositionBasePoint>({
        module: 'positions',
        load: getPositionBasePoints,
        breakdowns: [
            // First: it says which of two very different recordings a point came
            // from. A phone logs one a minute, a watch one a second.
            { key: 'source', field: 'fSource', label: 'Source', format: sourceLabel },
            { key: 'segment_type', field: 'fSegmentType', label: 'Segment type' },
            { key: 'activity_type', field: 'fActivityType', label: 'Activity' },
            { key: 'semantic_type', field: 'fSemanticType', label: 'Place type' },
            {
                key: 'speed',
                label: 'Speed',
                of: (point) => point.speedKmh,
                widening: true,
                tails: 0.001,
                unit: 'km/h',
                missing: 'without a speed',
            },
            {
                key: 'azimuth',
                label: 'Direction',
                // Every ten degrees, the first bar due north: 355° to 5°.
                of: ({ azimuthDegrees: degrees }) =>
                    degrees !== null && degrees >= 355 ? degrees - 360 : degrees,
                perUnit: 0.1,
                format: (degrees: number) => `${degrees}°`,
                ticks: [
                    [0, 'N'],
                    [180, 'S'],
                    [90, 'E'],
                    [270, 'W'],
                ],
                missing: 'without a direction',
                cyclic: true,
            },
            {
                key: 'altitude',
                label: 'Altitude',
                // Google Timeline keeps none: without another recorder, no chart.
                of: (point) => point.altitudeMeters,
                widening: true,
                tails: 0.002,
                unit: 'm',
                missing: 'without an altitude',
            },
            { key: 'novelty', field: 'fNovelty', label: 'Novelty' },
            YEAR,
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
        ],
        dimensions: [...ZONE_LEVELS],
        tests: () => {
            if (view !== 'map' || !viewport) return [];
            const [[west, south], [east, north]] = viewport;
            const pass = ({ lon, lat }: PositionBasePoint) =>
                lon >= west && lon <= east && lat >= south && lat <= north;
            return [{ key: MAP, value: viewport, pass }];
        },
        measures: [
            {
                key: 'time',
                label: 'Time',
                hint: 'Weighted by hours spent',
                of: (point) => point.presenceMins,
                format: formatDuration,
            },
            {
                key: 'km',
                label: 'Distance',
                hint: 'Weighted by kilometres covered',
                of: (point) => point.distanceMeters / 1000,
                format: (value) => `${Math.round(value).toLocaleString()} km`,
            },
            {
                key: 'points',
                label: 'Points',
                hint: 'One unit per recorded point',
                of: () => 1,
                format: (value) => value.toLocaleString(),
            },
        ],
    });

    // The zones are found in the background after the import: written onto the
    // points already loaded, so the map keeps its viewport.
    $effect(() => {
        const { points } = explorer;
        if (geoEnrichment.version === 0 || points.length === 0) return;
        patchGeoAttributes(points).then(
            () => explorer.refresh(),
            (error) => console.error('Failed to read the zones:', error)
        );
    });

    const zonePoints = explorer.except(...ZONE_LEVELS.map(({ key }) => key));
    const tree = $derived(
        buildPathHierarchy(
            pathRows(zonePoints.points, ZONE_LEVELS, explorer.measure.of),
            'All locations'
        )
    );

    /** The map dims what the filters leave out, whatever part of it is in view. */
    const mapPoints = explorer.except(MAP);

    function onViewportChange(bounds: MapBounds, moved: boolean) {
        viewport = bounds;
        // The map also fits itself to the data, which nobody chose.
        if (!moved) return;
        trackThrottled('filter-set', 'map_viewport', { dimension: 'map_viewport', origin: 'map' });
    }

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        const minutes = points.reduce((sum, point) => sum + point.presenceMins, 0);
        const meters = points.reduce((sum, point) => sum + point.distanceMeters, 0);
        const places = new Set(points.map((point) => point.placeId));
        places.delete('');
        return [
            { value: formatDurationLong(minutes), label: 'time' },
            { value: `${Math.round(meters / 1000).toLocaleString()} km`, label: 'distance' },
            { value: places.size.toLocaleString(), label: 'unique places' },
            { value: points.length.toLocaleString(), label: 'segments' },
        ];
    });

    /** Where a point is, most specific first; a city often shares its department's name. */
    function zoneLine(point: PositionBasePoint): string {
        const names = ZONE_LEVELS.map(({ field }) => point[field])
            .filter((name) => name !== 'Unknown')
            .reverse();
        return names.filter((name, i) => name !== names[i - 1]).join(' · ');
    }

    function tooltip(point: PositionBasePoint) {
        const still = point.fSegmentType === 'stationary';
        const detail = still ? point.fSemanticType : point.fActivityType;
        const lines = [formatAt(point.at), formatDuration(point.mins)];
        const zone = zoneLine(point);
        if (zone) lines.push(zone);
        return { title: detail !== 'Unknown' ? detail : still ? 'Visit' : 'Move', lines };
    }
</script>

<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    rightName={view}
    rightWidth="calc((100% - 1rem) * 0.4)"
>
    {#snippet right()}
        <ExplorerPanel label={view === 'map' ? 'Map' : 'Treemap'}>
            {#snippet header()}
                <div class="views">
                    <MeasureToggle
                        label={null}
                        options={VIEWS}
                        value={view}
                        onChange={(key) => {
                            trackControl('positions-explorer', 'spatial-view', key);
                            view = key;
                        }}
                    />
                </div>
            {/snippet}
            {#snippet children({ width, height })}
                {#if view === 'map'}
                    <LocationMap
                        data={explorer.points}
                        active={mapPoints.passes}
                        {width}
                        {height}
                        {onViewportChange}
                        formatTooltip={tooltip}
                        colorOf={explorer.colorOf}
                        colorCategories={explorer.colorCategories}
                    />
                {:else if geoEnrichment.ready}
                    <TreemapExplorer
                        data={tree}
                        {width}
                        {height}
                        filters={explorer.filters}
                        levels={ZONE_LEVELS}
                        rootLabel="All locations"
                        formatValue={explorer.measure.format}
                    />
                {:else}
                    <div class="pending" role="status">
                        {#if geoEnrichment.failed}
                            <p>Location details unavailable.</p>
                            <p class="hint">The map and the timeline still work.</p>
                        {:else}
                            <p>Locating your points…</p>
                            <p class="hint">
                                {geoEnrichment.state?.message ?? 'Preparing map data…'}
                            </p>
                            <div class="track">
                                <div
                                    class="fill"
                                    style:width="{Math.round(
                                        (geoEnrichment.state?.progress ?? 0) * 100
                                    )}%"
                                ></div>
                            </div>
                        {/if}
                    </div>
                {/if}
            {/snippet}
        </ExplorerPanel>
    {/snippet}
</ExplorerShell>

<style>
    .views {
        flex: none;
        align-self: flex-end;
    }

    .pending {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.35rem;
        height: 100%;
        max-width: 18rem;
        margin: 0 auto;
        text-align: center;
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
    }

    .hint {
        font-size: var(--text-small);
        opacity: 0.75;
        font-variant-numeric: tabular-nums;
    }

    .track {
        width: 100%;
        height: 3px;
        margin-top: 0.35rem;
        border-radius: var(--radius-pill);
        overflow: hidden;
        background: hsl(var(--secondary) / 0.6);
    }

    .fill {
        height: 100%;
        border-radius: var(--radius-pill);
        background: var(--module-fill);
        transition: width 0.4s ease;
    }
</style>
