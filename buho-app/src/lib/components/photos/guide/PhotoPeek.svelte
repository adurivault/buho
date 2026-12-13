<script lang="ts" module>
    export interface PeekRow {
        label: string;
        value: string;
        /** Drawn stronger: the row the figure is about right now. */
        current?: boolean;
    }

    /** What a figure needs to open a card over one of its pictures. */
    export interface PeekAt {
        uuid: string;
        /** The middle of the picture's edge the card hangs from, in the figure's pixels. */
        x: number;
        y: number;
        /** The card goes above the picture, not under it: there is no room under it on screen. */
        above?: boolean;
    }

    /** Roughly how tall a card is, to tell whether it fits under its picture. */
    const CARD_HEIGHT = 420;

    /** Where `element` sits in `container`, as a card would point at it. */
    export function peekAt(uuid: string, element: Element, container: Element): PeekAt {
        const box = element.getBoundingClientRect();
        const frame = container.getBoundingClientRect();
        const room = typeof window === 'undefined' ? Infinity : window.innerHeight - box.bottom;
        const above = room < CARD_HEIGHT && box.top > room;
        return {
            uuid,
            x: box.left - frame.left + box.width / 2,
            y: (above ? box.top : box.bottom) - frame.top,
            above,
        };
    }
</script>

<script lang="ts">
    import X from '@lucide/svelte/icons/x';
    import PhotoThumb from '../PhotoThumb.svelte';

    /**
     * A card over a figure, opened by a click on one of its pictures: the
     * picture larger, and what the figure knows about it. It opens where the
     * picture is, so the page does not move; Escape, the close button or a
     * click anywhere else closes it.
     */
    interface Props {
        at: PeekAt;
        /** The figure's width, to keep the card inside it. */
        width: number;
        title: string;
        lines?: string[];
        rows?: PeekRow[];
        onClose: () => void;
    }

    let { at, width, title, lines = [], rows = [], onClose }: Props = $props();

    const CARD = 272;

    let card = $state<HTMLElement | null>(null);

    const left = $derived(Math.max(0, Math.min(width - CARD, at.x - CARD / 2)));

    function outside(event: PointerEvent) {
        if (card && event.target instanceof Node && !card.contains(event.target)) onClose();
    }
</script>

<svelte:window
    onkeydown={(event) => {
        if (event.key === 'Escape') onClose();
    }}
    onpointerdown={outside}
/>

<div
    class="peek"
    bind:this={card}
    style:left="{left}px"
    style:top="{at.above ? at.y - 8 : at.y + 8}px"
    class:above={at.above}
    style:width="{CARD}px"
    role="dialog"
    aria-label={title}
>
    <button type="button" class="close" aria-label="Close" onclick={onClose}>
        <X size={14} strokeWidth={2} aria-hidden="true" />
    </button>
    <div class="picture">
        <PhotoThumb uuid={at.uuid} size="large" fit="contain" label="No preview" />
    </div>
    <strong>{title}</strong>
    {#each lines as line, index (index)}
        <span class="line">{line}</span>
    {/each}
    {#if rows.length > 0}
        <dl>
            {#each rows as row (row.label)}
                <div class:current={row.current}>
                    <dt>{row.label}</dt>
                    <dd class="guide-value">{row.value}</dd>
                </div>
            {/each}
        </dl>
    {/if}
</div>

<style>
    .peek {
        position: absolute;
        z-index: 20;
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        padding: 0.6rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--popover));
        box-shadow: 0 10px 30px hsl(var(--foreground) / 0.18);
        font-size: var(--text-small);
        color: hsl(var(--popover-foreground));
    }

    .peek.above {
        transform: translateY(-100%);
    }

    .close {
        position: absolute;
        top: 0.9rem;
        right: 0.9rem;
        z-index: 1;
        display: inline-flex;
        padding: 0.2rem;
        border: none;
        border-radius: var(--radius-pill);
        background: hsl(var(--background) / 0.85);
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .picture {
        height: 190px;
        margin-bottom: 0.25rem;
        border-radius: var(--radius-md);
        overflow: hidden;
    }

    strong {
        font-weight: 600;
        color: hsl(var(--foreground));
    }

    .line {
        color: hsl(var(--muted-foreground));
    }

    dl {
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
        margin: 0.2rem 0 0;
    }

    dl div {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        color: hsl(var(--muted-foreground));
    }

    dl div.current {
        font-weight: 600;
        color: hsl(var(--foreground));
    }

    dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
    }
</style>
