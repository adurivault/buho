<script lang="ts">
    import type { MonthCount } from '#lib/data/queries/photosQueries.ts';
    import { CHART, MARK, fillVar, verticalBar } from '#lib/visualizations/d3/chart.ts';

    /**
     * Photos and videos taken each month, one column per month from the
     * library's first to its last; the split between them is in the tooltip.
     * (Stacked, they could not be told apart on ink, where a module's fill and
     * peak are the same colour.) A month with none keeps its slot, so a gap in
     * the library reads as one.
     */
    interface Props {
        months: MonthCount[];
        height?: number;
    }

    let { months, height = 220 }: Props = $props();

    let width = $state(0);
    const MARGIN = { top: 12, right: 8, bottom: 22, left: 40 };

    const innerWidth = $derived(Math.max(0, width - MARGIN.left - MARGIN.right));
    const innerHeight = $derived(height - MARGIN.top - MARGIN.bottom);
    const top = $derived(Math.max(1, ...months.map((m) => m.photos + m.videos)));
    const slot = $derived(months.length ? innerWidth / months.length : 0);
    const barWidth = $derived(
        Math.max(1, Math.min(MARK.barMax, slot - Math.min(MARK.gap, slot / 3)))
    );

    const y = (value: number) => innerHeight - (value / top) * innerHeight;

    /** A tick under January of every year, thinned out on a long library. */
    const yearTicks = $derived.by(() => {
        const januaries = months
            .map((m, i) => ({ i, year: m.month.slice(0, 4), month: m.month.slice(5) }))
            .filter((m) => m.month === '01' || m.i === 0);
        const every = Math.max(1, Math.ceil(januaries.length / Math.max(1, innerWidth / 48)));
        return januaries.filter((_, i) => i % every === 0);
    });

    const valueTicks = $derived([0, Math.round(top / 2), top]);

    const monthName = (month: string) =>
        new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, {
            month: 'long',
            year: 'numeric',
        });

    function tip(m: MonthCount): string {
        const photos = `${m.photos.toLocaleString()} photo${m.photos === 1 ? '' : 's'}`;
        const videos = m.videos
            ? `, ${m.videos.toLocaleString()} video${m.videos === 1 ? '' : 's'}`
            : '';
        return `${monthName(m.month)} · ${photos}${videos}`;
    }
</script>

<div class="month-bars" bind:clientWidth={width}>
    {#if width > 0}
        <svg class="chart-svg" {width} {height} role="img" aria-label="Photos and videos per month">
            <g transform="translate({MARGIN.left},{MARGIN.top})">
                {#each valueTicks as tick (tick)}
                    <line x1="0" x2={innerWidth} y1={y(tick)} y2={y(tick)} stroke={CHART.grid} />
                    <text x="-6" y={y(tick)} dy="0.32em" text-anchor="end" fill={CHART.muted}>
                        {tick.toLocaleString()}
                    </text>
                {/each}
                {#each months as m, i (m.month)}
                    {@const x = i * slot + (slot - barWidth) / 2}
                    <g>
                        <title>{tip(m)}</title>
                        <rect
                            x={i * slot}
                            y="0"
                            width={slot}
                            height={innerHeight}
                            fill="transparent"
                        />
                        {#if m.photos + m.videos > 0}
                            <path
                                d={verticalBar(x, barWidth, innerHeight, y(m.photos + m.videos))}
                                fill={fillVar('photos')}
                            />
                        {/if}
                    </g>
                {/each}
                <line
                    x1="0"
                    x2={innerWidth}
                    y1={innerHeight}
                    y2={innerHeight}
                    stroke={CHART.axis}
                />
                {#each yearTicks as tick (tick.i)}
                    <text
                        x={tick.i * slot}
                        y={innerHeight + 15}
                        fill={CHART.muted}
                        text-anchor="start"
                    >
                        {tick.year}
                    </text>
                {/each}
            </g>
        </svg>
    {/if}
</div>

<style>
    .month-bars {
        width: 100%;
        min-height: 1px;
    }
</style>
