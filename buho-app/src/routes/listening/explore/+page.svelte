<script lang="ts">
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import TreemapExplorer from '#lib/components/visualizations/TreemapExplorer.svelte';
    import { getPlayBasePoints, type PlayBasePoint } from '#lib/data/queries/listeningQueries.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer } from '#lib/explorer/explorer.svelte.ts';
    import { listeningMeasure } from '#lib/stores/listeningMeasure.svelte.ts';
    import { formatAt } from '#lib/utils/dates.ts';
    import { formatDurationLong } from '#lib/utils/duration.ts';
    import { MODIFIER_LABEL, openLink } from '#lib/utils/links.ts';
    import { MEASURE_OPTIONS, formatMeasure } from '#lib/utils/measure.ts';
    import { spotifyUrl } from '#lib/utils/spotify.ts';
    import {
        buildPathHierarchy,
        pathRows,
        type FieldLevel,
    } from '#lib/visualizations/treemapHierarchy.ts';

    const LEVELS: FieldLevel<PlayBasePoint>[] = [
        { key: 'artist_name', field: 'fArtist', other: 'Other artists' },
        { key: 'album_name', field: 'fAlbum', other: 'Other albums' },
        { key: 'track_name', field: 'fTrack', other: 'Other tracks' },
    ];

    const flag = (yes: string, no: string) => (value: string) =>
        value === 'True' ? yes : value === 'False' ? no : value;

    const explorer = new Explorer<PlayBasePoint>({
        module: 'listening',
        load: getPlayBasePoints,
        breakdowns: [
            // First: coloring by service is what tells a Deezer play from a
            // Spotify one, merged as they are in the same artists.
            { key: 'source', field: 'source', label: 'Service' },
            { key: 'ip_addr', field: 'ip', label: 'IP address' },
            { key: 'country', field: 'country', label: 'Country' },
            { key: 'platform_clean', field: 'platform', label: 'Platform' },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            { key: 'reason_start', field: 'reasonStart', label: 'Reason start' },
            { key: 'media_type', field: 'mediaType', label: 'Media type' },
            {
                key: 'shuffle',
                field: 'shuffle',
                label: 'Shuffle',
                format: flag('Shuffle', 'In order'),
            },
            {
                key: 'skipped',
                field: 'skipped',
                label: 'Skipped',
                format: flag('Skipped', 'Completed'),
            },
            {
                key: 'offline',
                field: 'offline',
                label: 'Offline',
                format: flag('Offline', 'Online'),
            },
        ],
        dimensions: LEVELS,
        measures: MEASURE_OPTIONS.map((option) => ({
            ...option,
            of: option.key === 'plays' ? () => 1 : (play: PlayBasePoint) => play.mins,
            format: (value: number) => formatMeasure(option.key, value),
        })),
        // Shared with the guide, which draws the same history.
        measureStore: listeningMeasure,
        // On line breaks, so a phrase cannot match across two of them.
        textOf: (play) => `${play.fTrack}\n${play.fArtist}\n${play.fAlbum}`,
    });

    const treemapPlays = explorer.except(...LEVELS.map(({ key }) => key));
    const tree = $derived(
        buildPathHierarchy(
            pathRows(treemapPlays.points, LEVELS, explorer.measure.of, (play) =>
                spotifyUrl(play.trackUri)
            ),
            'All artists'
        )
    );

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        /** How many different values, the one that stands for none left out. */
        const distinct = (field: 'fArtist' | 'fAlbum' | 'trackNo', missing?: string) => {
            const values = new Set<string | number>(points.map((play) => play[field]));
            if (missing) values.delete(missing);
            return values.size.toLocaleString();
        };
        const minutes = points.reduce((sum, play) => sum + play.mins, 0);
        return [
            // Scrobbles carry no duration: "0 seconds" would be false.
            ...(listeningMeasure.selectable
                ? [{ value: formatDurationLong(minutes), label: 'listened' }]
                : []),
            { value: distinct('fArtist', 'Unknown'), label: 'unique artists' },
            { value: distinct('fAlbum', 'Unknown album'), label: 'unique albums' },
            { value: distinct('trackNo'), label: 'unique tracks' },
            { value: points.length.toLocaleString(), label: 'listens' },
        ];
    });

    const openHint = `${MODIFIER_LABEL}+click to play on Spotify`;

    const tooltip = (play: PlayBasePoint) => ({
        title: play.fTrack,
        lines: [play.fArtist, formatAt(play.at)],
        hint: play.trackUri ? openHint : undefined,
    });
</script>

<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    onPointClick={(play) => openLink(spotifyUrl(play.trackUri))}
    searchPlaceholder="Search tracks, artists, albums"
    measurable={listeningMeasure.selectable}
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
                    rootLabel="All artists"
                    formatValue={explorer.measure.format}
                    {openHint}
                />
            {/snippet}
        </ExplorerPanel>
    {/snippet}
</ExplorerShell>
