<script lang="ts">
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import TreemapExplorer from '#lib/components/visualizations/TreemapExplorer.svelte';
    import {
        getViewingBasePoints,
        type ViewingBasePoint,
    } from '#lib/data/queries/watchingQueries.ts';
    import { sourceLabel } from '#lib/data/sources/catalog.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer, YEAR } from '#lib/explorer/explorer.svelte.ts';
    import { formatAt } from '#lib/utils/dates.ts';
    import { formatDuration, formatDurationLong } from '#lib/utils/duration.ts';
    import { plural } from '#lib/utils/format.ts';
    import { countryName } from '#lib/visualizations/listeningGuide.ts';
    import {
        buildPathHierarchy,
        pathRows,
        type FieldLevel,
    } from '#lib/visualizations/treemapHierarchy.ts';

    /** A film has neither season nor episode, and stops at its title. */
    const LEVELS: FieldLevel<ViewingBasePoint>[] = [
        { key: 'show', field: 'fShow', other: 'Other titles' },
        { key: 'season', field: 'fSeason', other: 'Other seasons' },
        { key: 'episode', field: 'fEpisode', other: 'Other episodes' },
    ];

    const explorer = new Explorer<ViewingBasePoint>({
        module: 'watching',
        load: getViewingBasePoints,
        breakdowns: [
            // First: an account is often shared, and the profiles share nothing else.
            { key: 'profile', field: 'fProfile', label: 'Profile' },
            { key: 'source', field: 'fSource', label: 'Service', format: sourceLabel },
            { key: 'kind', field: 'fKind', label: 'Kind' },
            { key: 'device', field: 'fDevice', label: 'Device' },
            {
                key: 'autoplay',
                field: 'fAutoplay',
                label: 'Autoplay',
                format: (value: string) =>
                    value === 'True' ? 'Started by itself' : value === 'False' ? 'Started' : value,
            },
            {
                key: 'country',
                field: 'fCountry',
                label: 'Country',
                format: (value: string) => (value === 'Unknown' ? value : countryName(value)),
            },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            YEAR,
        ],
        dimensions: LEVELS,
        measures: [
            { key: 'time', label: 'Time', of: ({ mins }) => mins, format: formatDuration },
            {
                key: 'viewings',
                label: 'Viewings',
                of: () => 1,
                format: (value) => `${value.toLocaleString()} ${plural(value, 'viewing')}`,
            },
        ],
        // The title as the export has it already names the series and the season.
        textOf: ({ title }) => title,
        colorBy: 'profile',
    });

    const treemapViewings = explorer.except(...LEVELS.map(({ key }) => key));
    const tree = $derived(
        buildPathHierarchy(
            pathRows(treemapViewings.points, LEVELS, explorer.measure.of),
            'Everything watched'
        )
    );

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        const minutes = points.reduce((sum, { mins }) => sum + mins, 0);
        const distinct = (kind: string, field: 'fShow' | 'title') =>
            new Set(points.filter(({ fKind }) => fKind === kind).map((point) => point[field])).size;
        const series = distinct('Series', 'fShow');
        const episodes = distinct('Series', 'title');
        const films = distinct('Films', 'fShow');
        return [
            { value: formatDurationLong(minutes), label: 'watched' },
            { value: series.toLocaleString(), label: 'series' },
            { value: episodes.toLocaleString(), label: plural(episodes, 'episode') },
            { value: films.toLocaleString(), label: plural(films, 'film') },
        ];
    });

    const tooltip = ({ fShow, fSeason, fEpisode, fProfile, mins, at }: ViewingBasePoint) => ({
        title: fShow,
        lines: [
            [fSeason, fEpisode].filter(Boolean).join(' · '),
            `${formatAt(at)}, for ${formatDuration(mins)}`,
            fProfile === 'Unknown' ? '' : fProfile,
        ].filter(Boolean),
    });
</script>

<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    searchPlaceholder="Search series, episodes, films"
    rightName="treemap"
    rightWidth="calc((100% - 1rem) * 0.4)"
>
    {#snippet right()}
        <ExplorerPanel label="Treemap">
            {#snippet children({ width, height })}
                <TreemapExplorer
                    data={tree}
                    {width}
                    {height}
                    filters={explorer.filters}
                    levels={LEVELS}
                    rootLabel="Everything watched"
                    formatValue={explorer.measure.format}
                />
            {/snippet}
        </ExplorerPanel>
    {/snippet}
</ExplorerShell>
