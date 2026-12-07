<script lang="ts">
    import type { MonthScore } from '#lib/data/queries/photosQueries.ts';
    import { CHART, MARK, fillVar, peakVar } from '#lib/visualizations/d3/chart.ts';

    /**
     * One Photos score month by month: the median photo as a line, the middle
     * half of the month's photos as the band around it. Months with no scored
     * photo break the line rather than bridging it.
     */
    interface Props {
        months: MonthScore[];
        label: string;
        height?: number;
    }

    let { months, label, height = 220 }: Props = $props();

    let width = $state(0);
    const MARGIN = { top: 12, right: 8, bottom: 22, left: 40 };

    const innerWidth = $derived(Math.max(0, width - MARGIN.left - MARGIN.right));
    const innerHeight = $derived(height - MARGIN.top - MARGIN.bottom);

    /** Every month between the first and the last scored one, so gaps keep their width. */
    const span = $derived.by(() => {
        if (months.length === 0) return [];
        const [fy, fm] = months[0].month.split('-').map(Number);
        const [ly, lm] = months[months.length - 1].month.split('-').map(Number);
        const all: string[] = [];
        let [year, month] = [fy, fm];
        while (year < ly || (year === ly && month <= lm)) {
            all.push(`${year}-${String(month).padStart(2, '0')}`);
            month += 1;
            if (month > 12) [year, month] = [year + 1, 1];
        }
        return all;
    });
    const index = $derived(new Map(span.map((month, i) => [month, i])));

    const domain = $derived.by(() => {
        if (months.length === 0) return [0, 1];
        const lo = Math.min(...months.map((m) => m.low));
        const hi = Math.max(...months.map((m) => m.high));
        const pad = (hi - lo) * 0.05 || 0.05;
        return [lo - pad, hi + pad];
    });

    const x = (month: string) =>
        span.length <= 1
            ? innerWidth / 2
            : ((index.get(month) ?? 0) / (span.length - 1)) * innerWidth;
    const y = (value: number) =>
        innerHeight - ((value - domain[0]) / (domain[1] - domain[0])) * innerHeight;

    /** Runs of consecutive months, each drawn as its own band and line. */
    const runs = $derived.by(() => {
        const out: MonthScore[][] = [];
        let current: MonthScore[] = [];
        let previous = -2;
        for (const m of months) {
            const i = index.get(m.month) ?? 0;
            if (i !== previous + 1 && current.length) {
                out.push(current);
                current = [];
            }
            current.push(m);
            previous = i;
        }
        if (current.length) out.push(current);
        return out;
    });

    const band = (run: MonthScore[]) =>
        `M${run.map((m) => `${x(m.month)},${y(m.high)}`).join('L')}L${[...run]
            .reverse()
            .map((m) => `${x(m.month)},${y(m.low)}`)
            .join('L')}Z`;
    const line = (run: MonthScore[]) =>
        `M${run.map((m) => `${x(m.month)},${y(m.median)}`).join('L')}`;

    const ticks = $derived([domain[0], (domain[0] + domain[1]) / 2, domain[1]]);
    const yearTicks = $derived.by(() => {
        const januaries = span.filter((month, i) => month.endsWith('-01') || i === 0);
        const every = Math.max(1, Math.ceil(januaries.length / Math.max(1, innerWidth / 48)));
        return januaries.filter((_, i) => i % every === 0);
    });

    const round = (v: number) => (Math.round(v * 100) / 100).toLocaleString();
</script>

<div class="score-band" bind:clientWidth={width}>
    {#if width > 0}
        <svg class="chart-svg" {width} {height} role="img" aria-label="{label} score per month">
            <g transform="translate({MARGIN.left},{MARGIN.top})">
                {#each ticks as tick (tick)}
                    <line x1="0" x2={innerWidth} y1={y(tick)} y2={y(tick)} stroke={CHART.grid} />
                    <text x="-6" y={y(tick)} dy="0.32em" text-anchor="end" fill={CHART.muted}>
                        {round(tick)}
                    </text>
                {/each}
                {#each runs as run, i (i)}
                    <path d={band(run)} fill={fillVar('photos')} fill-opacity="0.45" />
                    <path
                        d={line(run)}
                        fill="none"
                        stroke={peakVar('photos')}
                        stroke-width={MARK.line}
                    />
                    {#each run as m (m.month)}
                        <circle
                            cx={x(m.month)}
                            cy={y(m.median)}
                            r={run.length === 1 ? MARK.dotRadius : 0}
                            fill={peakVar('photos')}
                        />
                        <rect
                            x={x(m.month) - Math.max(2, innerWidth / Math.max(1, span.length) / 2)}
                            y="0"
                            width={Math.max(4, innerWidth / Math.max(1, span.length))}
                            height={innerHeight}
                            fill="transparent"
                        >
                            <title>
                                {m.month} · median {round(m.median)}, middle half {round(
                                    m.low
                                )}–{round(m.high)} · {m.scored.toLocaleString()} photos
                            </title>
                        </rect>
                    {/each}
                {/each}
                <line
                    x1="0"
                    x2={innerWidth}
                    y1={innerHeight}
                    y2={innerHeight}
                    stroke={CHART.axis}
                />
                {#each yearTicks as month (month)}
                    <text x={x(month)} y={innerHeight + 15} fill={CHART.muted}>
                        {month.slice(0, 4)}
                    </text>
                {/each}
            </g>
        </svg>
    {/if}
</div>

<style>
    .score-band {
        width: 100%;
        min-height: 1px;
    }
</style>
