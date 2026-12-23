<script lang="ts">
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import GaitDistribution from '#lib/components/visualizations/GaitDistribution.svelte';
    import { getStepBasePoints, type StepBasePoint } from '#lib/data/queries/stepsQueries.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer, YEAR, type BarDimension } from '#lib/explorer/explorer.svelte.ts';
    import { formatAt, formatClock } from '#lib/utils/dates.ts';
    import { categoricalColor } from '#lib/utils/dimensionColors.ts';
    import { formatDuration } from '#lib/utils/duration.ts';
    import {
        CADENCE_AXIS,
        inGaitSelection,
        SPEED_AXIS,
        STRIDE_AXIS,
        type GaitAxis,
        type GaitSeries,
    } from '#lib/visualizations/gaitDistribution.ts';

    /**
     * How the steps were walked has a panel of its own: it draws the whole
     * distribution, and filters by range. Cadence keeps its bands besides,
     * because the constellation is coloured by them.
     *
     * Each axis with what it reads off a packet. Cadence reads either counter: the
     * panel counts a mixed window's run in the running curve, and its blended
     * cadence may fall outside the range that curve was picked on.
     */
    const GAIT: { axis: GaitAxis; read: (packet: StepBasePoint) => (number | null)[] }[] = [
        { axis: CADENCE_AXIS, read: (p) => [p.walkCadenceSpm, p.runCadenceSpm] },
        { axis: SPEED_AXIS, read: (p) => [p.walkingSpeed] },
        { axis: STRIDE_AXIS, read: (p) => [p.stepLength] },
    ];

    /** An axis among the breakdowns, cut and filtered on the same bars as its panel. */
    const gaitBars = (
        { key, label, unit, barsPerUnit }: GaitAxis,
        of: (packet: StepBasePoint) => number | null
    ): BarDimension<StepBasePoint> => ({
        key,
        label,
        of,
        unit,
        perUnit: barsPerUnit,
        tails: 0.005,
        missing: 'not measured',
    });

    const explorer: Explorer<StepBasePoint> = new Explorer<StepBasePoint>({
        module: 'steps',
        load: getStepBasePoints,
        breakdowns: [
            { key: 'intensity', field: 'fIntensity', label: 'Intensity' },
            {
                key: 'span',
                label: 'Window',
                of: (packet) => packet.spanMins,
                widening: true,
                tails: 0.002,
                format: formatDuration,
                ticks: [
                    [60, '1 h'],
                    [15, '15 min'],
                    [1, '1 min'],
                    [360, '6 h'],
                ],
            },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            YEAR,
            gaitBars(SPEED_AXIS, (packet) => packet.walkingSpeed),
            gaitBars(STRIDE_AXIS, (packet) => packet.stepLength),
        ],
        colorDimensions: [{ key: CADENCE_AXIS.key, field: 'fCadence' }],
        // The dimension that tells a stroll from a run.
        colorBy: CADENCE_AXIS.key,
        // The other two axes are breakdowns, which filter by range on their own.
        tests: () => {
            const range = explorer.range(CADENCE_AXIS.key);
            if (!range) return [];
            const pass = (packet: StepBasePoint) =>
                [packet.walkCadenceSpm, packet.runCadenceSpm].some((value) =>
                    inGaitSelection(value, range, CADENCE_AXIS)
                );
            return [{ key: CADENCE_AXIS.key, value: range, pass }];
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

    /** The axes at least one packet has a reading on. */
    const measured = $derived(
        GAIT.filter(({ read }) => explorer.points.some((p) => read(p).some((v) => v !== null))).map(
            ({ axis }) => axis
        )
    );
    /**
     * A watch times the movement, which makes a cadence. A phone does not, but it
     * measures the speed and the step length of some walks: without a cadence,
     * those two take the panel.
     */
    const hasCadence = $derived(measured.includes(CADENCE_AXIS));
    const panels = $derived(hasCadence || measured.length === 0 ? [CADENCE_AXIS] : measured);

    /** What has a panel needs no small chart as well. */
    const breakdowns = $derived(
        explorer.breakdowns.filter(({ key }) => !panels.some((axis) => axis.key === key))
    );

    // The constellation starts out coloured by cadence: without one, by the first panel.
    $effect(() => {
        if (panels.includes(CADENCE_AXIS) || explorer.colorBy !== CADENCE_AXIS.key) return;
        explorer.toggleColor(panels[0].key);
    });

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

    /** Each panel keeps its shape whole and highlights the range picked on it. */
    const packets = {
        cadence: explorer.except('cadence'),
        speed: explorer.except('speed'),
        stride: explorer.except('stride'),
    };
    /** The two overlap around fast walking, so running gets a hue of its own. */
    const colors = $derived({
        walking: 'var(--module-fill)',
        running: categoricalColor(3),
    });

    function seriesOf(axis: GaitAxis): GaitSeries[] {
        const { points } = packets[axis.key];
        const column = (read: (packet: StepBasePoint) => number) => Float64Array.from(points, read);
        // NaN, not 0: a packet without a reading has nothing to report, and
        // zeroing it would pile a fake mode against the left edge.
        if (axis.key !== 'cadence') {
            const field = axis.key === 'speed' ? 'walkingSpeed' : 'stepLength';
            return [
                {
                    key: 'walking',
                    label: 'Walking',
                    values: column((p) => p[field] ?? NaN),
                    weights: column(explorer.measure.of),
                },
            ];
        }
        const active = explorer.measure.key === 'active';
        return [
            {
                key: 'walking',
                label: 'Walking',
                values: column((p) => p.walkCadenceSpm ?? NaN),
                weights: column((p) => (active ? p.walkActiveMins : p.walkSteps)),
            },
            {
                key: 'running',
                label: 'Running',
                values: column((p) => p.runCadenceSpm ?? NaN),
                weights: column((p) => (active ? p.runActiveMins : p.runSteps)),
            },
        ];
    }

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

<!-- Only a recorder that times the movement gives a cadence, or minutes to weigh by. -->
<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    {breakdowns}
    measurable={hasCadence}
    rightName={panels.map(({ label }) => label.toLowerCase()).join(' and ')}
>
    {#snippet right()}
        {#each panels as axis (axis.key)}
            <ExplorerPanel label="{axis.label} distribution" stackedHeight="22rem">
                <GaitDistribution
                    {axis}
                    series={seriesOf(axis)}
                    {colors}
                    range={explorer.range(axis.key)}
                    onSelect={(range) => explorer.filter(axis.key, range, 'bar')}
                    formatValue={explorer.measure.format}
                    colorByActive={explorer.colorBy === axis.key}
                    onToggleColorBy={() => explorer.toggleColor(axis.key)}
                />
            </ExplorerPanel>
        {/each}
    {/snippet}
</ExplorerShell>
