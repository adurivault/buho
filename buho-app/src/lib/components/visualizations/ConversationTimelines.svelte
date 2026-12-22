<script lang="ts">
    import * as d3 from 'd3';
    import Users from '@lucide/svelte/icons/users';
    import type { MessageBasePoint } from '#lib/data/queries/messagesQueries.ts';
    import type { ExplorerMeasure } from '#lib/explorer/explorer.svelte.ts';
    import { trackControl } from '#lib/analytics.ts';
    import { DAY_MS, formatShortDay, isoDay } from '#lib/utils/dates.ts';
    import { RECEIVED_COLOR, SENT_COLOR } from '#lib/utils/dimensionColors.ts';
    import { percent } from '#lib/utils/format.ts';
    import type { Domain } from '#lib/visualizations/constellation.ts';
    import {
        conversationTimelines,
        orderConversations,
        timelineRuns,
        type ConversationOrder,
        type ConversationRow,
    } from '#lib/visualizations/conversations.ts';
    import { sequentialRamp } from '#lib/visualizations/d3/chart.ts';
    import { bucketLabel, stripTicks, timeBuckets } from '#lib/visualizations/timeBuckets.ts';
    import { placeTooltip } from '#lib/visualizations/tooltip.ts';
    import ChipGroup from './ChipGroup.svelte';

    /**
     * One line per conversation: when it was alive and how much, on the time
     * axis of the constellation beside it, who wrote it, and what it adds up to.
     */
    interface Props {
        /** The selected messages. */
        points: MessageBasePoint[];
        /** The days the timelines run over, first and last, in epoch ms. */
        domain: Domain;
        measure: ExplorerMeasure<MessageBasePoint>;
        selected: string | null;
        onSelect: (contact: string | null) => void;
    }

    let { points, domain, measure, selected, onSelect }: Props = $props();

    const ORDERS: { key: ConversationOrder; label: string }[] = [
        { key: 'biggest', label: 'Biggest' },
        { key: 'oldest', label: 'Oldest' },
        { key: 'latest', label: 'Latest' },
    ];
    let order = $state<ConversationOrder>('biggest');

    const RAMP = sequentialRamp('messages');
    /** A bucket narrower than this is a hairline, too thin to compare shades on. */
    const BUCKET_PX = 3;
    /** The strips' own width, stretched to the column's. */
    const STRIP = 1000;

    let hostEl = $state<HTMLDivElement>();
    let axisEl = $state<HTMLDivElement>();
    let axisWidth = $state(0);

    /** The last day counts whole. */
    const span = $derived<Domain>([domain[0], domain[1] + DAY_MS]);
    const most = $derived(Math.max(12, Math.floor((axisWidth || 120) / BUCKET_PX)));
    const buckets = $derived(timeBuckets(span, most));
    const timelines = $derived(conversationTimelines(points, measure.of, buckets));
    const rows = $derived(orderConversations(timelines.rows, order));

    const ticks = $derived(stripTicks(span, axisWidth));

    const stripX = $derived(d3.scaleLinear().domain(span).range([0, STRIP]).clamp(true));

    /** A conversation's strip: one path per shade. */
    function shades({ amounts }: ConversationRow) {
        const paths = new Map<number, string>();
        for (const { from, to, level } of timelineRuns(amounts, timelines.peak, RAMP.length)) {
            const left = stripX(buckets.edges[from]);
            const right = stripX(buckets.edges[to]);
            paths.set(level, `${paths.get(level) ?? ''}M${left},0H${right}V1H${left}Z`);
        }
        return [...paths].map(([level, d]) => ({ level, d, color: RAMP[level - 1] }));
    }

    const share = (part: number, { total }: ConversationRow) => (total > 0 ? part / total : 0);
    const byYou = (row: ConversationRow) => `${percent(share(row.sent, row))} written by you`;

    let tooltip = $state.raw<{ x: number; y: number; title: string; lines: string[] } | null>(null);

    function showTooltip(event: PointerEvent, row: ConversationRow) {
        const lines = [
            `${measure.format(row.total)} · ${byYou(row)}`,
            `${formatShortDay(isoDay(row.first))} – ${formatShortDay(isoDay(row.last))}`,
        ];
        if (row.people?.length) {
            const people = row.people.map((p) => `${p.sender} ${percent(share(p.value, row))}`);
            lines.push(people.join(', '));
        }
        const bucket = bucketUnder(event);
        if (bucket !== -1) {
            lines.unshift(
                `${bucketLabel(buckets, bucket)}: ${measure.format(row.amounts[bucket])}`
            );
        }
        const place = placeTooltip(event, hostEl, { width: 230, height: 24 + lines.length * 17 });
        tooltip = { ...place, title: row.contact, lines };
    }

    /** The bucket the pointer is over, -1 beside the strips. */
    function bucketUnder(event: PointerEvent): number {
        const box = axisEl?.getBoundingClientRect();
        if (!box?.width || event.clientX < box.left || event.clientX >= box.right) return -1;
        const at = span[0] + ((event.clientX - box.left) / box.width) * (span[1] - span[0]);
        return d3.bisectRight(buckets.edges, at) - 1;
    }
</script>

<div class="panel" bind:this={hostEl}>
    <div class="panel-head">
        <h3>
            Conversations
            <span class="count">
                {#if rows.length < timelines.count}{rows.length.toLocaleString()} of{/if}
                {timelines.count.toLocaleString()}
            </span>
        </h3>
        <ChipGroup
            label="Order"
            options={ORDERS}
            value={order}
            onPick={(key) => {
                trackControl('messages-explorer', 'conversation-order', key);
                order = key;
            }}
        />
    </div>

    <div class="table" onpointerleave={() => (tooltip = null)} role="presentation">
        <div class="heads" aria-hidden="true">
            <span class="ramp">
                less
                <span class="steps">
                    {#each RAMP as color (color)}<span style:background={color}></span>{/each}
                </span>
                more
            </span>
            <div class="axis" bind:this={axisEl} bind:clientWidth={axisWidth}>
                {#each ticks as { label, left } (label)}
                    <span style:left="{left}px">{label}</span>
                {/each}
            </div>
            <span class="you"><span class="key" style:background={SENT_COLOR}></span>you</span>
            <span class="total">total</span>
        </div>

        <ul>
            {#each rows as row (row.contact)}
                <li>
                    <button
                        type="button"
                        class="row"
                        aria-pressed={selected === row.contact}
                        aria-label="{row.contact}{row.isGroup ? ' (group)' : ''}: {measure.format(
                            row.total
                        )}, {byYou(row)}"
                        onclick={() => onSelect(selected === row.contact ? null : row.contact)}
                        onpointermove={(event) => showTooltip(event, row)}
                    >
                        <span class="name">
                            <span class="text">{row.contact}</span>
                            {#if row.isGroup}<Users class="group" size={12} />{/if}
                        </span>
                        <svg class="strip" viewBox="0 0 {STRIP} 1" preserveAspectRatio="none">
                            {#each shades(row) as { level, d, color } (level)}
                                <path {d} style:fill={color} />
                            {/each}
                        </svg>
                        <span class="share" style:background={RECEIVED_COLOR}>
                            <span
                                style:width="{share(row.sent, row) * 100}%"
                                style:background={SENT_COLOR}
                            ></span>
                        </span>
                        <span class="total">{row.total.toLocaleString()}</span>
                    </button>
                </li>
            {/each}
        </ul>
    </div>
    {#if rows.length === 0}
        <p class="empty">Nothing matches the current filters.</p>
    {/if}

    {#if tooltip}
        <div class="chart-tooltip" style:left="{tooltip.x}px" style:top="{tooltip.y}px">
            <strong>{tooltip.title}</strong>
            {#each tooltip.lines as line (line)}<span>{line}</span>{/each}
        </div>
    {/if}
</div>

<style>
    .panel {
        position: relative;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        width: 100%;
        height: 100%;
        min-height: 0;
    }

    .panel-head {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.35rem 0.75rem;
    }

    h3 {
        margin: 0;
        font-size: var(--text-small);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: hsl(var(--muted-foreground));
    }

    .count {
        margin-left: 0.25rem;
        font-weight: 400;
        text-transform: none;
        letter-spacing: 0;
        font-variant-numeric: tabular-nums;
    }

    /* One grid for the heads and every row, so the columns line up whatever the
       names and the totals take. */
    .table {
        flex: 0 1 auto;
        min-height: 0;
        overflow-y: auto;
        scrollbar-width: thin;
        display: grid;
        grid-template-columns:
            minmax(0, clamp(6.25rem, 32%, 14rem)) minmax(0, 1fr)
            2.25rem max-content;
        align-content: start;
        column-gap: 0.6rem;
    }

    .heads,
    ul,
    li,
    .row {
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: subgrid;
        align-items: center;
    }

    .heads {
        position: sticky;
        top: 0;
        z-index: 1;
        height: 1.35rem;
        background: hsl(var(--card));
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .ramp {
        display: flex;
        align-items: center;
        gap: 0.3rem;
        padding-left: 0.25rem;
    }

    .steps {
        display: flex;
    }

    .steps span {
        width: 0.4rem;
        height: 0.55rem;
    }

    .axis {
        position: relative;
        height: 100%;
    }

    .axis span {
        position: absolute;
        top: 50%;
        transform: translate(-50%, -50%);
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }

    .you {
        display: flex;
        align-items: center;
        gap: 0.25rem;
    }

    .key {
        width: 0.5rem;
        height: 0.5rem;
    }

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .row {
        height: 1.3rem;
        padding: 0;
        border: none;
        border-radius: var(--radius-sm);
        background: transparent;
        color: hsl(var(--foreground));
        font-size: var(--text-small);
        text-align: left;
        cursor: pointer;
    }

    .row:hover {
        background: hsl(var(--muted));
    }

    .row[aria-pressed='true'] {
        background: var(--module-soft);
        font-weight: 600;
    }

    .name {
        display: flex;
        align-items: center;
        gap: 0.3rem;
        min-width: 0;
        padding-left: 0.25rem;
    }

    .text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .name :global(.group) {
        flex: none;
        color: hsl(var(--muted-foreground));
    }

    /* The line a conversation runs along, there before and after it too, so the
       eye gets from a name to a strip that starts years later. */
    .strip {
        display: block;
        width: 100%;
        height: 0.8rem;
        background: linear-gradient(var(--chart-grid), var(--chart-grid)) center / 100% 1px
            no-repeat;
        shape-rendering: crispEdges;
    }

    /* Half and half meets at the notch. */
    .share {
        position: relative;
        display: flex;
        height: 0.4rem;
    }

    .share::after {
        content: '';
        position: absolute;
        inset: -2px auto -2px 50%;
        width: 1px;
        background: hsl(var(--foreground));
    }

    .total {
        padding-right: 0.25rem;
        text-align: right;
        font-variant-numeric: tabular-nums;
    }

    .row .total {
        color: hsl(var(--muted-foreground));
    }

    .empty {
        margin: 0;
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
    }
</style>
