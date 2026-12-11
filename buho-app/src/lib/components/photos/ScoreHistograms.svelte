<script lang="ts" module>
    export interface HistogramRow {
        id: string;
        label: string;
        /** Its family's colour. */
        color: string;
        /** The family's name: the histograms are grouped under it. */
        family: string;
        /** Photos of the selection per bin, every other filter applied. */
        bins: number[];
        /** Photos of the whole library per bin. */
        base: number[];
        /** The bins' edges: bin `i` runs from `edges[i]` to `edges[i + 1]`, the outliers in the end bins. */
        edges: number[];
        /** The bins picked, when this score is filtered. */
        picked: [number, number] | null;
    }
</script>

<script lang="ts">
    import InfoHint from '#lib/components/InfoHint.svelte';

    /**
     * A small histogram for each of Photos' scores, each one a filter. Drag
     * across one to keep the photos in that range; drag its edges to widen or
     * narrow it, drag inside it to move it, ✕ to let it go. Every other view —
     * these histograms included — narrows to it. Each histogram ignores its
     * own range, like the pies, so the bars outside it stay there to pick.
     *
     * The pale bars are the whole library, the strong ones the selection,
     * each scaled to its own tallest bar, on a square-root scale: what shows
     * is where the selection sits against the library, not how many it holds.
     */
    interface Props {
        rows: HistogramRow[];
        /** Where a photo hovered elsewhere sits on each score, as a share of the width. */
        markers?: Record<string, number | null>;
        onPick: (id: string, bins: [number, number] | null) => void;
    }

    let { rows, markers = {}, onPick }: Props = $props();

    type Mode = 'new' | 'move' | 'left' | 'right';
    let drag = $state<{
        id: string;
        mode: Mode;
        start: number;
        origin: [number, number];
        range: [number, number];
        moved: boolean;
    } | null>(null);
    let hover = $state<{ id: string; bin: number } | null>(null);

    const families = $derived.by(() => {
        const groups: { name: string; color: string; rows: HistogramRow[] }[] = [];
        for (const row of rows) {
            const last = groups[groups.length - 1];
            if (last && last.name === row.family) last.rows.push(row);
            else groups.push({ name: row.family, color: row.color, rows: [row] });
        }
        return groups;
    });

    function binAt(event: PointerEvent, plot: HTMLElement, count: number): number {
        const box = plot.getBoundingClientRect();
        const at = Math.floor(((event.clientX - box.left) / box.width) * count);
        return Math.min(count - 1, Math.max(0, at));
    }

    /** The plot the pointer is over, whichever of its parts got the event. */
    function plotOf(event: PointerEvent): HTMLElement {
        return (event.currentTarget as HTMLElement).closest('.plot') as HTMLElement;
    }

    function begin(event: PointerEvent, row: HistogramRow, mode?: Mode) {
        event.stopPropagation();
        const plot = plotOf(event);
        try {
            plot.setPointerCapture(event.pointerId);
        } catch {
            // A pointer the browser no longer tracks: the drag still works inside the plot.
        }
        const bin = binAt(event, plot, row.bins.length);
        const picked = row.picked;
        const resolved: Mode =
            mode ?? (picked && bin >= picked[0] && bin <= picked[1] ? 'move' : 'new');
        const origin: [number, number] = picked ?? [bin, bin];
        drag = {
            id: row.id,
            mode: resolved,
            start: bin,
            origin,
            range: resolved === 'new' ? [bin, bin] : origin,
            moved: false,
        };
        if (resolved === 'new') onPick(row.id, [bin, bin]);
    }

    function extend(event: PointerEvent, row: HistogramRow) {
        const bin = binAt(event, plotOf(event), row.bins.length);
        hover = { id: row.id, bin };
        if (!drag || drag.id !== row.id) return;
        const last = row.bins.length - 1;
        const [a, b] = drag.origin;
        let range: [number, number];
        if (drag.mode === 'new') {
            range = [Math.min(drag.start, bin), Math.max(drag.start, bin)];
        } else if (drag.mode === 'left') {
            range = [Math.min(bin, b), b];
        } else if (drag.mode === 'right') {
            range = [a, Math.max(bin, a)];
        } else {
            const shift = Math.min(Math.max(bin - drag.start, -a), last - b);
            range = [a + shift, b + shift];
        }
        const changed = range[0] !== drag.range[0] || range[1] !== drag.range[1];
        drag = { ...drag, range, moved: drag.moved || bin !== drag.start };
        // Everything follows the drag as it goes, not only when it ends.
        if (changed) onPick(row.id, range);
    }

    function end(row: HistogramRow) {
        if (!drag || drag.id !== row.id) return;
        const { mode, moved } = drag;
        drag = null;
        // A click inside the range, without a drag, lets it go; a drag has
        // already been applied as it went.
        if (mode === 'move' && !moved) onPick(row.id, null);
    }

    /** The range drawn while dragging, else the one picked. */
    const shown = (row: HistogramRow): [number, number] | null =>
        drag && drag.id === row.id ? drag.range : row.picked;

    // Fit every histogram in the panel, whatever the screen: the plots take
    // the height that is left once the names and gaps are counted, within
    // bounds, and only past those bounds does the panel scroll.
    let boxWidth = $state(0);
    let boxHeight = $state(0);
    const REM = 16;
    const MIN_COLUMN = 6.4 * REM;
    const COLUMN_GAP = 0.6 * REM;
    const ROW_GAP = 0.4 * REM;
    const FAMILY_GAP = 0.55 * REM;
    const FAMILY_NAME = 1.25 * REM;
    const CELL_HEAD = REM;
    /** Room kept above the first row for its tooltip. */
    const HEADROOM = 2.4 * REM;
    const plotHeight = $derived.by(() => {
        if (!boxWidth || !boxHeight || !families.length) return 1.5 * REM;
        const columns = Math.max(
            1,
            Math.floor((boxWidth + COLUMN_GAP) / (MIN_COLUMN + COLUMN_GAP))
        );
        let rows = 0;
        let fixed = HEADROOM + (families.length - 1) * FAMILY_GAP;
        for (const family of families) {
            const familyRows = Math.ceil(family.rows.length / columns);
            rows += familyRows;
            fixed += FAMILY_NAME + (familyRows - 1) * ROW_GAP + familyRows * CELL_HEAD;
        }
        return Math.min(2.75 * REM, Math.max(0.9 * REM, (boxHeight - fixed) / rows));
    });

    const peak = (values: number[]) => Math.max(1, ...values);
    /**
     * Bar height on a square-root scale: most scores pile up in a bin or two,
     * and a linear scale would flatten the tails people want to pick from.
     */
    const scale = (count: number, top: number) => Math.sqrt(count / top) * 100;

    const value = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

    /** "0.42 to 0.47", open at the ends where the outliers are. */
    function spanText(row: HistogramRow, first: number, last: number): string {
        const from = row.edges[first];
        const to = row.edges[last + 1];
        if (first <= 0 && last >= row.bins.length - 1) return 'Every value';
        if (first <= 0) return `Below ${value(to)}`;
        if (last >= row.bins.length - 1) return `${value(from)} and above`;
        return `${value(from)} to ${value(to)}`;
    }

    /** What the tooltip says: the range being dragged, or the bin under the pointer. */
    function tipFor(row: HistogramRow): { text: string; count: string; at: number } | null {
        if (drag && drag.id === row.id) {
            const [a, b] = drag.range;
            const sum = (list: number[]) => list.slice(a, b + 1).reduce((s, n) => s + n, 0);
            return {
                text: spanText(row, a, b),
                count: `${sum(row.bins).toLocaleString()} of ${sum(row.base).toLocaleString()} photos`,
                at: (a + b + 1) / 2 / row.bins.length,
            };
        }
        if (hover && hover.id === row.id) {
            const b = hover.bin;
            return {
                text: spanText(row, b, b),
                count: `${row.bins[b].toLocaleString()} of ${row.base[b].toLocaleString()} photos`,
                at: (b + 0.5) / row.bins.length,
            };
        }
        return null;
    }
</script>

<div class="histograms">
    <h3>
        Scores
        <InfoHint
            text="One histogram per score Photos gave the photos, lowest values on the left. Drag across one to keep only the photos in that range; drag its edges to widen or narrow it, drag inside it to move it, click inside it or ✕ to let it go. Pale bars: the whole library. Strong bars: the photos every other filter leaves."
        />
    </h3>
    <div
        class="families"
        bind:clientWidth={boxWidth}
        bind:clientHeight={boxHeight}
        style:--plot-height="{plotHeight}px"
    >
        {#each families as family (family.name)}
            <section class="family" style:--family={family.color}>
                <span class="family-name"><span class="swatch"></span>{family.name}</span>
                <div class="grid">
                    {#each family.rows as row (row.id)}
                        {@const range = shown(row)}
                        {@const top = peak(row.bins)}
                        {@const baseTop = peak(row.base)}
                        {@const tip = tipFor(row)}
                        <div class="cell">
                            <div class="head">
                                <span class="label" class:active={row.picked}>{row.label}</span>
                                {#if row.picked}
                                    <button
                                        type="button"
                                        class="clear"
                                        aria-label="Let go of the {row.label} range"
                                        onclick={() => onPick(row.id, null)}
                                    >
                                        ✕
                                    </button>
                                {/if}
                            </div>
                            <div
                                class="plot"
                                role="slider"
                                tabindex="-1"
                                aria-label="Filter by {row.label}"
                                aria-valuemin={0}
                                aria-valuemax={row.bins.length - 1}
                                aria-valuenow={range ? range[0] : 0}
                                onpointerdown={(event) => begin(event, row)}
                                onpointermove={(event) => extend(event, row)}
                                onpointerup={() => end(row)}
                                onpointerleave={() => (hover = null)}
                                onpointercancel={() => (drag = null)}
                            >
                                {#each row.bins as count, b (b)}
                                    {@const inside = !range || (b >= range[0] && b <= range[1])}
                                    <span class="bin">
                                        <span
                                            class="base"
                                            style:height="{scale(row.base[b], baseTop)}%"
                                        ></span>
                                        <span
                                            class="sel"
                                            class:out={!inside}
                                            style:height="{count
                                                ? Math.max(6, scale(count, top))
                                                : 0}%"
                                        ></span>
                                    </span>
                                {/each}
                                {#if range}
                                    <span
                                        class="range"
                                        style:left="{(range[0] / row.bins.length) * 100}%"
                                        style:width="{((range[1] - range[0] + 1) /
                                            row.bins.length) *
                                            100}%"
                                    >
                                        <span
                                            class="handle left"
                                            role="presentation"
                                            onpointerdown={(event) => begin(event, row, 'left')}
                                        ></span>
                                        <span
                                            class="handle right"
                                            role="presentation"
                                            onpointerdown={(event) => begin(event, row, 'right')}
                                        ></span>
                                    </span>
                                {/if}
                                {#if markers[row.id] != null}
                                    <span
                                        class="marker"
                                        style:left="{(markers[row.id] ?? 0) * 100}%"
                                        aria-hidden="true"
                                    ></span>
                                {/if}
                                {#if tip}
                                    <span
                                        class="tip"
                                        class:flip={tip.at > 0.6}
                                        style:left="{tip.at * 100}%"
                                        role="tooltip"
                                    >
                                        <strong>{tip.text}</strong>
                                        <span>{tip.count}</span>
                                    </span>
                                {/if}
                            </div>
                        </div>
                    {/each}
                </div>
            </section>
        {/each}
    </div>
</div>

<style>
    .histograms {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        min-height: 0;
        height: 100%;
    }

    h3 {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.875rem;
        font-weight: 600;
    }

    .families {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
        padding-top: 2.4rem;
        margin-top: -2rem;
    }

    .family-name {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        margin-bottom: 0.2rem;
        font-size: 0.68rem;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: hsl(var(--muted-foreground));
    }

    .swatch {
        width: 0.55rem;
        height: 0.55rem;
        border-radius: 999px;
        background: var(--family);
    }

    .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(6.4rem, 1fr));
        gap: 0.4rem 0.6rem;
    }

    .cell {
        min-width: 0;
    }

    .head {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        height: 1rem;
    }

    .label {
        flex: 1;
        min-width: 0;
        font-size: 0.7rem;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .label.active {
        font-weight: 600;
    }

    .clear {
        flex: none;
        width: 1rem;
        height: 1rem;
        padding: 0;
        border: 0;
        border-radius: 999px;
        background: transparent;
        color: hsl(var(--muted-foreground));
        font-size: 0.65rem;
        line-height: 1;
        cursor: pointer;
    }

    .clear:hover {
        color: hsl(var(--foreground));
        background: hsl(var(--muted));
    }

    .plot {
        position: relative;
        display: flex;
        align-items: flex-end;
        gap: 1px;
        height: var(--plot-height, 1.5rem);
        cursor: crosshair;
        touch-action: none;
        user-select: none;
    }

    .bin {
        position: relative;
        flex: 1;
        height: 100%;
    }

    .base,
    .sel {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        border-radius: 1px 1px 0 0;
    }

    .base {
        background: color-mix(in srgb, var(--family) 18%, transparent);
    }

    .sel {
        background: var(--family);
        transition: height 150ms;
    }

    .sel.out {
        opacity: 0.25;
    }

    .range {
        position: absolute;
        top: -2px;
        bottom: -2px;
        border: 1.5px solid hsl(var(--foreground));
        border-radius: 3px;
        pointer-events: none;
    }

    .handle {
        position: absolute;
        top: 50%;
        width: 6px;
        height: 70%;
        border-radius: 3px;
        background: hsl(var(--foreground));
        transform: translateY(-50%);
        cursor: ew-resize;
        pointer-events: auto;
    }

    /* A larger target than the grip shows. */
    .handle::after {
        content: '';
        position: absolute;
        inset: -6px;
    }

    .handle.left {
        left: -4px;
    }

    .handle.right {
        right: -4px;
    }

    /* The photo hovered in the constellation or the strip. */
    .marker {
        position: absolute;
        top: -4px;
        bottom: -2px;
        width: 2px;
        margin-left: -1px;
        background: hsl(var(--foreground));
        pointer-events: none;
    }

    .marker::before {
        content: '';
        position: absolute;
        top: -3px;
        left: 50%;
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: hsl(var(--foreground));
        transform: translateX(-50%);
    }

    .tip {
        position: absolute;
        bottom: calc(100% + 6px);
        z-index: 5;
        display: flex;
        flex-direction: column;
        width: max-content;
        padding: 0.2rem 0.4rem;
        transform: translateX(-50%);
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-sm, 6px);
        background: hsl(var(--card));
        box-shadow: 0 4px 14px rgb(0 0 0 / 0.18);
        font-size: 0.68rem;
        line-height: 1.3;
        pointer-events: none;
    }

    .tip.flip {
        transform: translateX(-80%);
    }
</style>
