<script lang="ts" module>
    export interface DayMark {
        id: string;
        /** Minutes after midnight, on the day's own clock. */
        start: number;
        /** Where it stops, for a mark that lasts; left out for an instant. */
        end?: number;
        /** The tooltip's first line. */
        title: string;
        lines?: string[];
        /** Drawn paler: a skip, a guess, whatever the step wants set back. */
        faint?: boolean;
        /**
         * How tall the bar stands, 0 to 1, from the bottom of the track: for
         * marks that carry an amount, such as steps a minute. Left out, every
         * mark is full height.
         */
        level?: number;
    }
</script>

<script lang="ts">
    /**
     * One day as a line, midnight to midnight, with a mark for every record in
     * it: a tick for an instant, a bar for something that lasted.
     *
     * The step of a guide where the reader goes from "every day" to "this day":
     * hover a mark to read it, click it (or move with the arrow keys) to pick it
     * for whatever the step shows next.
     */
    interface Props {
        marks: DayMark[];
        /** The picked mark, drawn in ink. */
        selected?: string | null;
        onSelect?: (id: string) => void;
        /** The mark under the pointer, or null when it leaves. */
        onHover?: (id: string | null) => void;
        label: string;
    }

    let { marks, selected = null, onSelect, onHover, label }: Props = $props();

    const HEIGHT = 92;
    const TRACK_TOP = 14;
    const TRACK_HEIGHT = 40;
    const MARGIN_X = 10;
    /** How far from a mark the pointer may be and still pick it, in pixels. */
    const REACH = 8;

    let width = $state(0);
    let hovered = $state<{ mark: DayMark; x: number } | null>(null);

    const plotWidth = $derived(Math.max(0, width - 2 * MARGIN_X));
    const xOf = (minute: number) =>
        MARGIN_X + (Math.max(0, Math.min(1440, minute)) / 1440) * plotWidth;

    const sorted = $derived([...marks].sort((a, b) => a.start - b.start));

    const HOURS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
    const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

    /** The mark nearest the pointer, within reach of its extent. */
    function markAt(px: number): DayMark | null {
        let best: DayMark | null = null;
        let bestDistance = Infinity;
        for (const mark of sorted) {
            const x0 = xOf(mark.start);
            const x1 = xOf(mark.end ?? mark.start);
            const distance = px < x0 ? x0 - px : px > x1 ? px - x1 : 0;
            if (distance < bestDistance) {
                best = mark;
                bestDistance = distance;
            }
        }
        return bestDistance <= REACH ? best : null;
    }

    function hover(mark: DayMark | null) {
        hovered = mark ? { mark, x: (xOf(mark.start) + xOf(mark.end ?? mark.start)) / 2 } : null;
        onHover?.(mark?.id ?? null);
    }

    function onPointerMove(event: PointerEvent) {
        const box = (event.currentTarget as SVGElement).getBoundingClientRect();
        hover(markAt(event.clientX - box.left));
    }

    function onClick(event: MouseEvent) {
        const box = (event.currentTarget as SVGElement).getBoundingClientRect();
        const mark = markAt(event.clientX - box.left);
        if (mark) onSelect?.(mark.id);
    }

    /** Left and right walk the marks in time order, picking as they go. */
    function onKeyDown(event: KeyboardEvent) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        if (sorted.length === 0) return;
        event.preventDefault();
        const current = sorted.findIndex((mark) => mark.id === (hovered?.mark.id ?? selected));
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const next =
            current < 0
                ? step > 0
                    ? 0
                    : sorted.length - 1
                : Math.max(0, Math.min(sorted.length - 1, current + step));
        hover(sorted[next]);
        onSelect?.(sorted[next].id);
    }

    const selectedIndex = $derived(sorted.findIndex((mark) => mark.id === selected));

    const tooltipLeft = $derived(hovered ? Math.max(0, Math.min(width - 220, hovered.x - 110)) : 0);
</script>

<div class="day-line" bind:clientWidth={width}>
    <!-- A slider over the day's marks: the arrow keys walk them in time order. -->
    <svg
        width={width || undefined}
        height={HEIGHT}
        viewBox="0 0 {width || 1} {HEIGHT}"
        role="slider"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, sorted.length - 1)}
        aria-valuenow={Math.max(0, selectedIndex)}
        aria-valuetext={sorted[selectedIndex]?.title ?? 'Nothing picked'}
        tabindex="0"
        onpointermove={onPointerMove}
        onpointerleave={() => hover(null)}
        onclick={onClick}
        onkeydown={onKeyDown}
        onblur={() => hover(null)}
    >
        <rect
            class="track"
            x={MARGIN_X}
            y={TRACK_TOP}
            width={plotWidth}
            height={TRACK_HEIGHT}
            rx="4"
        />
        {#each HOURS as hour (hour)}
            <line
                class="hour"
                x1={xOf(hour * 60)}
                x2={xOf(hour * 60)}
                y1={TRACK_TOP}
                y2={TRACK_TOP + TRACK_HEIGHT + 6}
            />
            <text
                class="hour-label"
                x={xOf(hour * 60)}
                y={TRACK_TOP + TRACK_HEIGHT + 22}
                text-anchor={hour === 0 ? 'start' : hour === 24 ? 'end' : 'middle'}
            >
                {hourLabel(hour)}
            </text>
        {/each}
        <!-- Keyed by position: a caller's ids are for picking, and nothing
             promises they never repeat. -->
        {#each sorted as mark, index (index)}
            {@const x0 = xOf(mark.start)}
            {@const x1 = xOf(mark.end ?? mark.start)}
            {@const picked = mark.id === selected || mark.id === hovered?.mark.id}
            {@const full = picked ? TRACK_HEIGHT + 8 : TRACK_HEIGHT - 8}
            {@const tall =
                mark.level === undefined
                    ? full
                    : Math.max(2, Math.min(1, mark.level) * (TRACK_HEIGHT - 8))}
            <rect
                class="mark"
                class:faint={mark.faint}
                class:picked
                x={x1 - x0 >= 2 ? x0 : x0 - 0.75}
                y={mark.level === undefined
                    ? picked
                        ? TRACK_TOP - 4
                        : TRACK_TOP + 4
                    : TRACK_TOP + TRACK_HEIGHT - 4 - tall}
                width={Math.max(1.5, x1 - x0)}
                height={tall}
                rx={x1 - x0 >= 4 ? 2 : 0}
            />
        {/each}
    </svg>

    {#if hovered}
        <div
            class="chart-tooltip"
            style:left="{tooltipLeft}px"
            style:top="{TRACK_TOP + TRACK_HEIGHT + 30}px"
        >
            <strong>{hovered.mark.title}</strong>
            {#each hovered.mark.lines ?? [] as line, index (index)}
                <span>{line}</span>
            {/each}
        </div>
    {/if}
</div>

<style>
    .day-line {
        position: relative;
        width: 100%;
    }

    svg {
        display: block;
        cursor: crosshair;
        outline: none;
    }

    svg:focus-visible .track {
        stroke: var(--module-accent);
        stroke-width: 2;
    }

    .track {
        fill: var(--chart-grid);
        fill-opacity: 0.35;
    }

    .hour {
        stroke: var(--chart-grid);
        stroke-width: 1;
    }

    .hour-label {
        fill: var(--chart-muted);
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
    }

    .mark {
        fill: var(--module-peak);
    }

    .mark.faint {
        fill: var(--module-fill);
        fill-opacity: 0.55;
    }

    .mark.picked {
        fill: var(--chart-ink);
        fill-opacity: 1;
    }

    .chart-tooltip {
        position: absolute;
        width: 220px;
        pointer-events: none;
    }
</style>
