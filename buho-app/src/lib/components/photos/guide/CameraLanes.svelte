<script lang="ts">
    import type { CameraLane } from '#lib/visualizations/photosGuide.ts';
    import { monthsBetween } from '#lib/visualizations/photosGuide.ts';
    import { stickyColor } from '#lib/utils/dimensionColors.ts';

    /**
     * The cameras named in the pictures' EXIF, one lane each, in the order
     * they first appear: a cell for every month the camera took something,
     * as strong as that month was busy for it. Hover a cell to read it.
     */
    interface Props {
        lanes: CameraLane[];
    }

    let { lanes }: Props = $props();

    /** Roughly a character of the lane names, to size their column. */
    const CHAR = 6.8;
    const LANE = 26;
    const BAR = 14;
    const AXIS = 22;

    let width = $state(0);
    let hovered = $state<{ lane: CameraLane; month: string; x: number; y: number } | null>(null);

    const months = $derived.by(() => {
        if (lanes.length === 0) return [] as string[];
        const first = lanes.reduce(
            (lo, lane) => (lane.first < lo ? lane.first : lo),
            lanes[0].first
        );
        const last = lanes.reduce((hi, lane) => (lane.last > hi ? lane.last : hi), lanes[0].last);
        return monthsBetween(first, last);
    });
    const index = $derived(new Map(months.map((month, i) => [month, i])));
    /** Wide enough for the longest name and its count, within reason. */
    const labelWidth = $derived(
        Math.round(
            Math.min(
                260,
                Math.max(150, Math.max(...lanes.map((lane) => lane.camera.length)) * CHAR + 56)
            )
        )
    );
    const nameRoom = $derived(Math.floor((labelWidth - 56) / CHAR));
    const plot = $derived(Math.max(0, width - labelWidth));
    const cell = $derived(months.length > 0 ? plot / months.length : 0);
    const height = $derived(lanes.length * LANE + AXIS);
    const xOf = (month: string) => labelWidth + (index.get(month) ?? 0) * cell;

    const colors = $derived(
        new Map(lanes.map((lane) => [lane.camera, stickyColor('fCamera', lane.camera)]))
    );

    /** Each lane's busiest month, which its cells are measured against. */
    const peaks = $derived(
        new Map(lanes.map((lane) => [lane.camera, Math.max(...lane.months.values())]))
    );

    const yearTicks = $derived.by(() => {
        const januaries = months.filter((month) => month.endsWith('-01'));
        const every = Math.max(1, Math.ceil((januaries.length * 44) / Math.max(1, plot)));
        return januaries.filter((_, i) => i % every === 0);
    });

    const monthLabel = (month: string) =>
        new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
</script>

<div class="lanes" bind:clientWidth={width}>
    {#if width > 0}
        <svg
            class="chart-svg"
            {width}
            {height}
            viewBox="0 0 {width} {height}"
            role="img"
            aria-label="Pictures by camera, month by month"
            onpointerleave={() => (hovered = null)}
        >
            {#each lanes as lane, row (lane.camera)}
                {@const top = row * LANE}
                {@const peak = peaks.get(lane.camera) ?? 1}
                <text class="name" x={0} y={top + LANE / 2} dominant-baseline="middle">
                    {lane.camera.length > nameRoom
                        ? `${lane.camera.slice(0, nameRoom - 1)}…`
                        : lane.camera}
                </text>
                <text
                    class="count"
                    x={labelWidth - 10}
                    y={top + LANE / 2}
                    dominant-baseline="middle"
                    text-anchor="end"
                >
                    {lane.items.toLocaleString()}
                </text>
                <line
                    class="span"
                    x1={xOf(lane.first)}
                    x2={xOf(lane.last) + cell}
                    y1={top + LANE / 2}
                    y2={top + LANE / 2}
                    stroke={colors.get(lane.camera)}
                />
                {#each [...lane.months] as [month, items] (month)}
                    <rect
                        role="presentation"
                        x={xOf(month)}
                        y={top + (LANE - BAR) / 2}
                        width={Math.max(1, cell - (cell > 4 ? 1 : 0))}
                        height={BAR}
                        rx={cell > 6 ? 2 : 0}
                        fill={colors.get(lane.camera)}
                        fill-opacity={0.2 + 0.8 * Math.sqrt(items / peak)}
                        onpointerenter={() =>
                            (hovered = { lane, month, x: xOf(month) + cell / 2, y: top })}
                    />
                {/each}
            {/each}
            {#each yearTicks as month (month)}
                <line
                    class="tick"
                    x1={xOf(month)}
                    x2={xOf(month)}
                    y1={height - AXIS}
                    y2={height - AXIS + 5}
                />
                <text x={xOf(month)} y={height - 4} text-anchor="middle" fill="currentColor">
                    {month.slice(0, 4)}
                </text>
            {/each}
        </svg>
        {#if hovered}
            <div
                class="chart-tooltip"
                style:left="{Math.max(0, Math.min(width - 200, hovered.x - 100))}px"
                style:top="{hovered.y + LANE + 4}px"
            >
                <strong>{hovered.lane.camera}</strong>
                <span>
                    {monthLabel(hovered.month)}: {(
                        hovered.lane.months.get(hovered.month) ?? 0
                    ).toLocaleString()}
                    {hovered.lane.months.get(hovered.month) === 1 ? 'picture' : 'pictures'}
                </span>
            </div>
        {/if}
    {/if}
</div>

<style>
    .lanes {
        position: relative;
        width: 100%;
    }

    .name {
        fill: var(--chart-ink);
        font-size: var(--text-small);
    }

    .count {
        fill: var(--chart-muted);
    }

    .span {
        stroke-width: 1;
        stroke-opacity: 0.45;
    }

    .tick {
        stroke: var(--chart-axis);
    }

    .chart-tooltip {
        width: 200px;
    }
</style>
