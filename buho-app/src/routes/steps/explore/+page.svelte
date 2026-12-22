<script lang="ts">
    import CadenceDistribution from '#lib/components/visualizations/CadenceDistribution.svelte';
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import {
        getStepBasePoints,
        NOT_MEASURED,
        type StepBasePoint,
    } from '#lib/data/queries/stepsQueries.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer } from '#lib/explorer/explorer.svelte.ts';
    import { formatAt, formatClock } from '#lib/utils/dates.ts';
    import { categoricalColor } from '#lib/utils/dimensionColors.ts';
    import { formatDuration } from '#lib/utils/duration.ts';
    import {
        inCadenceSelection,
        type CadenceSeries,
    } from '#lib/visualizations/cadenceDistribution.ts';

    /**
     * Cadence has a panel of its own instead of a pie: it draws the whole
     * distribution, and filters by range. The bands remain as a breakdown,
     * because the constellation is coloured by them.
     */
    const CADENCE = 'cadence';

    const withUnit = (unit: string) => (value: string) =>
        value === NOT_MEASURED ? value : `${value} ${unit}`;

    const explorer: Explorer<StepBasePoint> = new Explorer<StepBasePoint>({
        module: 'steps',
        load: getStepBasePoints,
        pies: [
            { key: 'intensity', field: 'fIntensity', label: 'Intensity' },
            { key: 'span', field: 'fSpan', label: 'Window' },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            { key: 'year', field: 'year', label: 'Year' },
            { key: 'speed', field: 'fSpeed', label: 'Walking speed', format: withUnit('km/h') },
            { key: 'stride', field: 'fStride', label: 'Step length', format: withUnit('cm') },
        ],
        colorDimensions: [{ key: CADENCE, field: 'fCadence' }],
        // The dimension that tells a stroll from a run.
        colorBy: CADENCE,
        tests: () => {
            const range = explorer.range(CADENCE);
            if (!range) return [];
            // Either counter at that pace keeps the window: the panel counts a
            // mixed window's run in the running curve, and its blended cadence
            // may fall outside the range that curve was picked on.
            const pass = ({ walkCadenceSpm, runCadenceSpm }: StepBasePoint) =>
                inCadenceSelection(walkCadenceSpm, range.min, range.max) ||
                inCadenceSelection(runCadenceSpm, range.min, range.max);
            return [{ key: CADENCE, value: range, pass }];
        },
        // Distance is not offered: the watch fills it in on 5–13% of packets, so
        // weighting by it would describe a tenth of the data as if it were all.
        measures: [
            {
                key: 'steps',
                label: 'Steps',
                hint: 'Weighted by steps taken',
                of: (packet) => packet.steps,
                format: (value) => `${Math.round(value).toLocaleString()} steps`,
            },
            {
                key: 'active',
                label: 'Active time',
                hint: 'Weighted by minutes actually moving',
                of: (packet) => packet.activeMins,
                format: formatDuration,
            },
        ],
    });

    /** Without a phone that measured gait, those two pies are one "Not measured" slice. */
    const hasGait = $derived(
        explorer.points.some((p) => p.walkingSpeed !== null || p.stepLength !== null)
    );
    const pies = $derived(
        explorer.pies.filter(({ key }) => hasGait || (key !== 'speed' && key !== 'stride'))
    );

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        const steps = points.reduce((sum, packet) => sum + packet.steps, 0);
        const minutes = points.reduce((sum, packet) => sum + packet.activeMins, 0);
        const days = new Set(points.map((packet) => packet.x)).size;
        return [
            { value: steps.toLocaleString(), label: 'steps' },
            { value: formatDuration(minutes), label: 'moving' },
            { value: days.toLocaleString(), label: 'active days' },
        ];
    });

    /** The panel keeps its shape whole and highlights the range picked on it. */
    const cadencePackets = explorer.except(CADENCE);
    /** The two overlap around fast walking, so running gets a hue of its own. */
    const cadenceColors = $derived({
        walking: 'var(--module-fill)',
        running: categoricalColor(3),
    });
    const cadenceSeries = $derived.by((): CadenceSeries[] => {
        const { points } = cadencePackets;
        const active = explorer.measure.key === 'active';
        const column = (read: (packet: StepBasePoint) => number) => Float64Array.from(points, read);
        // NaN, not 0: a counter with no active time has no pace to report, and
        // zeroing it would pile a fake mode against the left edge.
        return [
            {
                key: 'walking',
                label: 'Walking',
                cadences: column((p) => p.walkCadenceSpm ?? NaN),
                weights: column((p) => (active ? p.walkActiveMins : p.walkSteps)),
            },
            {
                key: 'running',
                label: 'Running',
                cadences: column((p) => p.runCadenceSpm ?? NaN),
                weights: column((p) => (active ? p.runActiveMins : p.runSteps)),
            },
        ];
    });

    function tooltip(packet: StepBasePoint) {
        const lines = [
            formatAt(packet.at),
            // The window and the movement inside it are different numbers, and
            // the gap between them is what a packet actually records.
            `${formatDuration(packet.activeMins)} moving, in a ${formatDuration(packet.spanMins)} window from ${formatClock(packet.startedAt)}`,
        ];
        if (packet.cadenceSpm !== null) lines.push(`${Math.round(packet.cadenceSpm)} steps/min`);
        const km = packet.distanceMeters / 1000;
        if (km >= 0.01) lines.push(`${km.toFixed(2)} km`);
        const { walkingSpeed: speed, stepLength: stride } = packet;
        const gait = [
            speed !== null ? `${speed.toFixed(1)} km/h` : null,
            stride !== null ? `${Math.round(stride)} cm steps` : null,
        ].filter(Boolean);
        if (gait.length) lines.push(gait.join(' · '));
        return { title: `${packet.steps.toLocaleString()} steps`, lines };
    }
</script>

<ExplorerShell {explorer} {indicators} {tooltip} {pies} rightName="cadence">
    {#snippet right()}
        <ExplorerPanel label="Cadence distribution" stackedHeight="22rem">
            <CadenceDistribution
                series={cadenceSeries}
                colors={cadenceColors}
                range={explorer.range(CADENCE)}
                onSelect={(range) => explorer.filter(CADENCE, range, 'bar')}
                formatValue={explorer.measure.format}
                colorByActive={explorer.colorBy === CADENCE}
                onToggleColorBy={() => explorer.toggleColor(CADENCE)}
            />
        </ExplorerPanel>
    {/snippet}
</ExplorerShell>
