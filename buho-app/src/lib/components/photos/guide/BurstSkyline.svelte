<script lang="ts">
    import type { BurstShot } from '#lib/data/queries/photosGuideQueries.ts';
    import PhotoThumb from '../PhotoThumb.svelte';

    /**
     * Every burst in the library, one column each in the order they were shot:
     * at its foot the frame the library shows, stacked above it the frames
     * Photos keeps out of sight. Hover a column to see the kept frame, click it
     * to open its day.
     */
    interface Props {
        bursts: BurstShot[];
        onPick?: (date: string) => void;
    }

    let { bursts, onPick }: Props = $props();

    const HEIGHT = 240;
    const AXIS = 22;
    /** The kept frame's height, whatever the scale: it has to show. */
    const KEPT = 5;

    let width = $state(0);
    let hovered = $state<number | null>(null);

    const column = $derived(bursts.length > 0 ? Math.min(40, width / bursts.length) : 0);
    const plotWidth = $derived(column * bursts.length);
    const left = $derived(Math.max(0, (width - plotWidth) / 2));
    const most = $derived(Math.max(2, ...bursts.map((burst) => burst.frames)));
    const unit = $derived((HEIGHT - AXIS - KEPT - 8) / (most - 1));
    const base = HEIGHT - AXIS;
    const gap = $derived(column >= 4 ? 1.5 : column >= 2 ? 0.5 : 0);

    /** A label under the first burst of each year, thinned to fit. */
    const yearTicks = $derived.by(() => {
        const firsts: Array<{ year: string; i: number }> = [];
        bursts.forEach((burst, i) => {
            const year = burst.date.slice(0, 4);
            if (firsts[firsts.length - 1]?.year !== year) firsts.push({ year, i });
        });
        let lastX = -Infinity;
        return firsts.filter(({ i }) => {
            const x = left + i * column;
            if (x - lastX < 40) return false;
            lastX = x;
            return true;
        });
    });

    function indexAt(event: PointerEvent | MouseEvent): number | null {
        const box = (event.currentTarget as SVGElement).getBoundingClientRect();
        const i = Math.floor((event.clientX - box.left - left) / column);
        return i >= 0 && i < bursts.length ? i : null;
    }

    const formatDay = (date: string) =>
        new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });

    const shown = $derived(hovered === null ? null : bursts[hovered]);

    /** Left and right walk the bursts; Enter opens the day of the one shown. */
    function onKeyDown(event: KeyboardEvent) {
        if (bursts.length === 0) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            const step = event.key === 'ArrowRight' ? 1 : -1;
            hovered =
                hovered === null
                    ? step > 0
                        ? 0
                        : bursts.length - 1
                    : Math.max(0, Math.min(bursts.length - 1, hovered + step));
        } else if (event.key === 'Enter' && hovered !== null) {
            onPick?.(bursts[hovered].date);
        }
    }
</script>

<div class="skyline" bind:clientWidth={width}>
    {#if width > 0}
        <svg
            class="chart-svg"
            {width}
            height={HEIGHT}
            viewBox="0 0 {width} {HEIGHT}"
            role="slider"
            tabindex="0"
            aria-label="Bursts, one column each: the kept frame at the foot, the frames out of sight above"
            aria-valuemin={0}
            aria-valuemax={Math.max(0, bursts.length - 1)}
            aria-valuenow={hovered ?? 0}
            aria-valuetext={shown
                ? `${formatDay(shown.date)}, ${shown.frames} frames`
                : 'No burst picked'}
            onpointermove={(event) => (hovered = indexAt(event))}
            onpointerleave={() => (hovered = null)}
            onblur={() => (hovered = null)}
            onkeydown={onKeyDown}
            onclick={(event) => {
                const i = indexAt(event);
                if (i !== null) onPick?.(bursts[i].date);
            }}
        >
            <line class="ground" x1={left} x2={left + plotWidth} y1={base + 0.5} y2={base + 0.5} />
            {#each bursts as burst, i (burst.uuid)}
                {@const x = left + i * column}
                {@const tall = (burst.frames - 1) * unit}
                <g class:dim={hovered !== null && hovered !== i}>
                    <rect
                        class="kept"
                        {x}
                        y={base - KEPT}
                        width={Math.max(0.6, column - gap)}
                        height={KEPT}
                        rx={column >= 6 ? 1.5 : 0}
                    />
                    {#if burst.frames > 1}
                        <rect
                            class="hidden-frames"
                            {x}
                            y={base - KEPT - 1 - tall}
                            width={Math.max(0.6, column - gap)}
                            height={tall}
                            rx={column >= 6 ? 1.5 : 0}
                        />
                        {#if unit >= 4 && column >= 4}
                            {#each { length: burst.frames - 2 } as _, f (f)}
                                <line
                                    class="seam"
                                    x1={x}
                                    x2={x + column - gap}
                                    y1={base - KEPT - 1 - (f + 1) * unit}
                                    y2={base - KEPT - 1 - (f + 1) * unit}
                                />
                            {/each}
                        {/if}
                    {/if}
                </g>
            {/each}
            {#each yearTicks as tick (tick.year)}
                <text x={left + tick.i * column} y={HEIGHT - 4} fill="currentColor">
                    {tick.year}
                </text>
            {/each}
        </svg>
        {#if shown && hovered !== null}
            <div
                class="chart-tooltip tip"
                style:left="{Math.max(0, Math.min(width - 180, left + hovered * column - 90))}px"
                style:top="{Math.max(0, base - KEPT - (shown.frames - 1) * unit - 190)}px"
            >
                <div class="frame"><PhotoThumb uuid={shown.uuid} label={shown.time} /></div>
                <strong>{formatDay(shown.date)}, {shown.time}</strong>
                <span>1 frame shown of {shown.frames.toLocaleString()} shot</span>
                <span class="hint">Click to open the day</span>
            </div>
        {/if}
    {/if}
</div>

<style>
    .skyline {
        position: relative;
        width: 100%;
    }

    svg {
        cursor: pointer;
        outline: none;
    }

    svg:focus-visible .ground {
        stroke: var(--module-accent);
        stroke-width: 2;
    }

    .ground {
        stroke: var(--chart-axis);
    }

    .kept {
        fill: var(--module-peak);
    }

    .hidden-frames {
        fill: var(--module-fill);
        fill-opacity: 0.55;
    }

    .seam {
        stroke: var(--chart-surface);
        stroke-width: 1;
    }

    g {
        transition: opacity 0.12s;
    }

    g.dim {
        opacity: 0.35;
    }

    .tip {
        width: 180px;
    }

    .frame {
        width: 100%;
        aspect-ratio: 4 / 3;
        margin-bottom: 0.3rem;
        border-radius: 4px;
        overflow: hidden;
    }
</style>
