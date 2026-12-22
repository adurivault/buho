<script lang="ts">
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import TreemapExplorer from '#lib/components/visualizations/TreemapExplorer.svelte';
    import {
        getActivityBasePoints,
        serviceLabel,
        type ActivityBasePoint,
    } from '#lib/data/queries/activityQueries.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer } from '#lib/explorer/explorer.svelte.ts';
    import { formatAt } from '#lib/utils/dates.ts';
    import { MODIFIER_LABEL, openLink } from '#lib/utils/links.ts';
    import { truncate } from '#lib/utils/text.ts';
    import {
        buildPathHierarchy,
        groupHostsBySite,
        groupQueriesByWord,
        pathRows,
        type FieldLevel,
    } from '#lib/visualizations/treemapHierarchy.ts';

    /**
     * An entry skips the levels it has no value on, and the grouping ones are
     * exclusive — it is a visit, a route or a search, never several. A YouTube
     * watch reads service → action → channel → title, a followed result
     * service → action → site → subdomain → page, a route
     * service → action → origin → destination, a search
     * service → action → first word → query.
     */
    const LEVELS: FieldLevel<ActivityBasePoint>[] = [
        { key: 'service', field: 'fService', other: 'Other services', label: serviceLabel },
        { key: 'action', field: 'fAction', other: 'Other actions' },
        { key: 'site', field: 'fSite', other: 'Other sites' },
        { key: 'domain', field: 'fDomain', other: 'Other subdomains' },
        { key: 'origin', field: 'fOrigin', other: 'Other origins' },
        { key: 'first_word', field: 'fFirstWord', other: 'Other words' },
        { key: 'secondary', field: 'secondary', other: 'Other channels' },
        { key: 'label', field: 'label', other: 'Other titles' },
    ];

    const explorer = new Explorer<ActivityBasePoint>({
        module: 'activity',
        load: getActivityBasePoints,
        pies: [
            { key: 'service', field: 'fService', label: 'Service', format: serviceLabel },
            { key: 'action', field: 'fAction', label: 'Action' },
            { key: 'is_ad', field: 'fAd', label: 'Ads' },
            { key: 'located', field: 'fLocated', label: 'Location' },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            { key: 'year', field: 'year', label: 'Year' },
        ],
        dimensions: LEVELS,
        measures: [
            {
                key: 'entries',
                label: 'Entries',
                of: () => 1,
                format: (value) => `${value.toLocaleString()} entries`,
            },
        ],
        // On a line break, so a phrase cannot match across the two.
        textOf: (entry) => `${entry.label}\n${entry.secondary}`,
        // Every service on one timeline is the point of this view, and it is
        // unreadable in a single hue.
        colorBy: 'service',
    });

    const treemapEntries = explorer.except(...LEVELS.map(({ key }) => key));
    const tree = $derived.by(() => {
        const rows = pathRows(
            treemapEntries.points,
            LEVELS,
            () => 1,
            (entry) => entry.url
        );
        groupHostsBySite(rows, 'site', 'domain');
        groupQueriesByWord(rows, 'first_word', 'label');
        return buildPathHierarchy(rows, 'All activity');
    });

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        const services = new Set(points.map((entry) => entry.fService)).size;
        const days = new Set(points.map((entry) => entry.x)).size;
        return [
            { value: points.length.toLocaleString(), label: 'entries' },
            { value: services.toLocaleString(), label: 'services' },
            { value: days.toLocaleString(), label: 'active days' },
        ];
    });

    const openHint = `${MODIFIER_LABEL}+click to open`;

    function tooltip(entry: ActivityBasePoint) {
        const lines = [`${entry.fAction} · ${formatAt(entry.at)}`];
        if (entry.secondary) lines.push(entry.secondary);
        return {
            title: truncate(entry.label, 110) || serviceLabel(entry.fService),
            lines,
            hint: entry.url ? openHint : undefined,
        };
    }
</script>

<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    onPointClick={(entry) => openLink(entry.url)}
    searchPlaceholder="Search titles, queries, channels"
    rightName="treemap"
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
                    rootLabel="All activity"
                    formatValue={explorer.measure.format}
                    {openHint}
                    colorMode="branch"
                />
            {/snippet}
        </ExplorerPanel>
    {/snippet}
</ExplorerShell>
