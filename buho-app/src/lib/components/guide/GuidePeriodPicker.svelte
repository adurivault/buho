<script lang="ts">
    import { tick, untrack, type Snippet } from 'svelte';
    import type { DateRange } from '#lib/data/queries/common.ts';
    import type { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { trackControl } from '#lib/analytics.ts';
    import {
        binsToRange,
        daysWithin,
        periodBins,
        periodTicks,
        rangeToBins,
        type DayAmount,
    } from '#lib/visualizations/guidePeriod.ts';
    import GuideValue from './GuideValue.svelte';

    /**
     * What the guide's figures are read from, in one sentence, and the window
     * they are read through: a histogram of the export with a handle at each
     * end. The sentence follows the handles as they move; the guide reads again
     * when they are let go.
     *
     * Before there is an export, the sentence holds placeholders and there is
     * no histogram.
     */
    interface Props {
        period: GuidePeriod;
        /** Every day of the export, in order, whatever the window. */
        days: DayAmount[];
        /** What the values count, after the number: "steps". */
        unit: { one: string; many: string };
        format?: (value: number) => string;
        /** More about them, in brackets after the unit; read through the window. */
        detail?: Snippet;
        /** What the sample is, when that is what is read: "an invented watch". */
        sample?: string;
        /** Analytics id of the guide: "steps-guide". */
        trackId: string;
    }

    let {
        period,
        days,
        unit,
        format = (value) => value.toLocaleString(),
        detail,
        sample,
        trackId,
    }: Props = $props();

    const bins = $derived(periodBins(days));
    const last = $derived(bins.length - 1);
    const ticks = $derived(periodTicks(bins));
    const top = $derived(Math.max(1, ...bins.map((bin) => bin.value)));

    /** The bars under the handles while they move; null once let go. */
    let draft = $state<[number, number] | null>(null);
    const picked = $derived(draft ?? rangeToBins(bins, period.range));
    const [from, to] = $derived(picked);
    const range = $derived<DateRange | undefined>(binsToRange(bins, from, to));
    const shown = $derived(daysWithin(days, range, (day) => day.date));
    const total = $derived(shown.reduce((sum, day) => sum + day.value, 0));
    const blank = $derived(bins.length === 0);

    /* --- the height of the sentence ---------------------------------------------- */

    const whole = $derived(days.reduce((sum, day) => sum + day.value, 0));

    let sentence = $state<HTMLElement | null>(null);
    let sentenceWidth = $state(0);
    let sentenceHeight = $state(0);
    /** The tallest it has been at this width: the brackets change length too, once let go. */
    let reserved = $state(0);
    let reservedAt = 0;
    $effect(() => {
        const [width, height] = [sentenceWidth, sentenceHeight];
        if (width !== reservedAt) {
            reservedAt = width;
            reserved = 0;
            tick().then(() => (reserved = Math.max(reserved, sentence?.clientHeight ?? 0)));
        } else if (height > untrack(() => reserved)) reserved = height;
    });

    const percent = (bin: number) => (bin / Math.max(1, bins.length)) * 100;

    function commit(next: [number, number]) {
        draft = null;
        const chosen = binsToRange(bins, ...next);
        if (
            chosen?.startDate === period.range?.startDate &&
            chosen?.endDate === period.range?.endDate
        ) {
            return;
        }
        // The dates are the reader's own: only that a window was picked is counted.
        trackControl(trackId, 'period', chosen ? 'window' : 'all');
        period.set(chosen);
    }

    /* --- dragging -------------------------------------------------------------- */

    type Grip = 'from' | 'to' | 'move' | 'draw';

    let track = $state<HTMLElement | null>(null);
    let drag: { grip: Grip; anchor: number; origin: [number, number]; pointer: number } | null =
        null;

    /** The bar under the pointer. */
    function binAt(event: PointerEvent): number {
        const box = track!.getBoundingClientRect();
        if (box.width === 0) return 0;
        const at = Math.floor(((event.clientX - box.left) / box.width) * bins.length);
        return Math.max(0, Math.min(last, at));
    }

    function startDrag(event: PointerEvent, handle?: 'from' | 'to') {
        if (event.button !== 0 || !track) return;
        event.stopPropagation();
        const anchor = binAt(event);
        const inside = range !== undefined && anchor >= from && anchor <= to;
        drag = {
            grip: handle ?? (inside ? 'move' : 'draw'),
            anchor,
            origin: [from, to],
            pointer: event.pointerId,
        };
        track.setPointerCapture?.(event.pointerId);
        if (drag.grip === 'draw') draft = [anchor, anchor];
    }

    function moveDrag(event: PointerEvent) {
        if (!drag || event.pointerId !== drag.pointer) return;
        const at = binAt(event);
        const [start, end] = drag.origin;
        if (drag.grip === 'from') draft = [Math.min(at, end), end];
        else if (drag.grip === 'to') draft = [start, Math.max(at, start)];
        else if (drag.grip === 'draw') {
            draft = [Math.min(at, drag.anchor), Math.max(at, drag.anchor)];
        } else {
            const shift = Math.max(-start, Math.min(last - end, at - drag.anchor));
            draft = [start + shift, end + shift];
        }
    }

    function endDrag(event: PointerEvent) {
        if (!drag || event.pointerId !== drag.pointer) return;
        drag = null;
        if (draft) commit(draft);
    }

    /** A touch that turned into a scroll: the window stays as it was. */
    function cancelDrag() {
        drag = null;
        draft = null;
    }

    /* --- keyboard --------------------------------------------------------------- */

    function handleKey(event: KeyboardEvent, handle: 'from' | 'to') {
        const at = handle === 'from' ? from : to;
        const [low, high] = handle === 'from' ? [0, to] : [from, last];
        const page = Math.max(1, Math.round(bins.length / 10));
        const target = {
            ArrowLeft: at - 1,
            ArrowDown: at - 1,
            ArrowRight: at + 1,
            ArrowUp: at + 1,
            PageDown: at - page,
            PageUp: at + page,
            Home: low,
            End: high,
        }[event.key];
        if (target === undefined) return;
        event.preventDefault();
        const next = Math.max(low, Math.min(high, target));
        commit(handle === 'from' ? [next, to] : [from, next]);
    }
</script>

{#snippet handle(side: 'from' | 'to')}
    {@const at = side === 'from' ? from : to}
    <div
        class="handle"
        style:left="{percent(side === 'from' ? from : to + 1)}%"
        role="slider"
        tabindex="0"
        aria-label={side === 'from' ? 'Start of the period' : 'End of the period'}
        aria-valuemin={side === 'from' ? 0 : from}
        aria-valuemax={side === 'from' ? to : last}
        aria-valuenow={at}
        aria-valuetext={side === 'from' ? bins[at].start : bins[at].end}
        onpointerdown={(event) => startDrag(event, side)}
        onkeydown={(event) => handleKey(event, side)}
    ></div>
{/snippet}

{#snippet line(
    amount: string | null,
    noun: string,
    count: number | null,
    start: string | null,
    end: string | null
)}
    This analysis covers <GuideValue value={amount} />
    {noun}{#if detail}<span class="detail" class:stale={draft !== null}>
            &nbsp;({@render detail()})
        </span>{/if} over
    <GuideValue value={count === null ? null : count.toLocaleString()} />
    {count === 1 ? 'day' : 'days'}, between
    <GuideValue value={start} /> and
    <GuideValue value={end} />.
    {#if sample && !blank}It reads the sample, {sample}.{/if}
{/snippet}

<section class="period" aria-label="Period covered">
    <div
        class="guide-prose sentence"
        bind:this={sentence}
        bind:clientWidth={sentenceWidth}
        bind:clientHeight={sentenceHeight}
        style:min-height="{reserved}px"
    >
        <p class="live">
            {@render line(
                blank ? null : format(total),
                total === 1 && !blank ? unit.one : unit.many,
                blank ? null : shown.length,
                blank ? null : bins[from].start,
                blank ? null : bins[to].end
            )}
        </p>
        {#if !blank}
            <!-- The same sentence at its longest, unseen: it holds the height, so the
                 histogram stays put under the pointer while the figures change length. -->
            <p class="longest" aria-hidden="true">
                {@render line(format(whole), unit.many, days.length, bins[0].start, bins[0].start)}
            </p>
        {/if}
    </div>

    {#if bins.length > 1}
        <!-- The handles are the accessible control; dragging on the bars is a shortcut to them. -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class="track"
            bind:this={track}
            onpointerdown={startDrag}
            onpointermove={moveDrag}
            onpointerup={endDrag}
            onpointercancel={cancelDrag}
        >
            <svg
                viewBox="0 0 {bins.length} 100"
                preserveAspectRatio="none"
                aria-hidden="true"
                focusable="false"
            >
                {#each bins as bin, index (bin.start)}
                    {@const height = bin.value > 0 ? Math.max(2, (bin.value / top) * 100) : 0}
                    <rect
                        class:out={index < from || index > to}
                        x={index + 0.08}
                        width="0.84"
                        y={100 - height}
                        {height}
                    />
                {/each}
            </svg>
            <div
                class="window"
                class:narrowed={range !== undefined}
                style:left="{percent(from)}%"
                style:width="{percent(to - from + 1)}%"
            ></div>
            {@render handle('from')}
            {@render handle('to')}
        </div>
        <div class="axis" aria-hidden="true">
            {#each ticks as tick (tick.bin)}
                <span style:left="{percent(tick.bin)}%">{tick.label}</span>
            {/each}
        </div>
        <div class="foot">
            {#if range}
                <button type="button" onclick={() => commit([0, last])}>Whole export</button>
            {:else}
                <span>Drag the handles to read a shorter period.</span>
            {/if}
        </div>
    {/if}
</section>

<style>
    .period {
        max-width: var(--guide-prose);
    }

    .sentence {
        display: grid;
        align-items: start;
    }

    .period .sentence p.live,
    .period .sentence p.longest {
        grid-area: 1 / 1;
        margin: 0;
    }

    .longest {
        visibility: hidden;
    }

    .detail {
        transition: opacity 120ms;
    }

    /* Counted by the guide, once the handles are let go. */
    .detail.stale {
        opacity: 0.35;
    }

    .track {
        position: relative;
        height: 4.5rem;
        margin-top: 1.25rem;
        border-bottom: 1px solid hsl(var(--border-strong));
        cursor: crosshair;
        touch-action: pan-y;
        user-select: none;
    }

    svg {
        display: block;
        width: 100%;
        height: 100%;
    }

    rect {
        fill: var(--module-fill);
    }

    rect.out {
        fill: hsl(var(--muted-foreground));
        opacity: 0.25;
    }

    .window {
        position: absolute;
        inset-block: 0;
        pointer-events: none;
    }

    .window.narrowed {
        background: var(--module-soft);
        mix-blend-mode: multiply;
        pointer-events: auto;
        cursor: grab;
    }

    :global(.dark) .window.narrowed {
        mix-blend-mode: screen;
    }

    .handle {
        position: absolute;
        inset-block: 0;
        width: 1.5rem;
        transform: translateX(-50%);
        cursor: ew-resize;
        touch-action: none;
        outline: none;
    }

    .handle::before {
        content: '';
        position: absolute;
        inset-block: 0;
        left: calc(50% - 1px);
        width: 2px;
        background: var(--module-accent);
    }

    .handle::after {
        content: '';
        position: absolute;
        top: calc(50% - 0.7rem);
        left: calc(50% - 0.3rem);
        width: 0.6rem;
        height: 1.4rem;
        border: 2px solid var(--module-accent);
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
    }

    .handle:focus-visible::after {
        box-shadow: 0 0 0 3px var(--module-soft);
        background: var(--module-accent);
    }

    .axis {
        position: relative;
        height: 1.4rem;
        overflow: hidden;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .axis span {
        position: absolute;
        top: 0.3rem;
        padding-left: 0.3rem;
        border-left: 1px solid hsl(var(--border-strong));
        line-height: 1;
        white-space: nowrap;
    }

    .foot {
        margin-top: 0.4rem;
        min-height: 1.75rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .foot button {
        padding: 0.2rem 0.75rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .foot button:hover {
        border-color: var(--module-accent);
    }
</style>
