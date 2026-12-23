<script lang="ts">
    import { trackControl } from '#lib/analytics.ts';

    /**
     * The name under one of the Explorers' small figures, a pie or a bar chart,
     * which is also the button that paints the constellation by its dimension.
     */
    interface Props {
        title: string;
        filterKey: string;
        /** Whether the constellation is painted by this dimension. */
        active: boolean;
        onToggle: () => void;
    }

    let { title, filterKey, active, onToggle }: Props = $props();
</script>

<button
    class="label"
    class:active
    type="button"
    role="radio"
    aria-checked={active}
    aria-label="Color the constellation by {title}"
    title="Color the constellation by this dimension"
    onclick={() => {
        trackControl('dimension-pie', 'color-by', filterKey);
        onToggle();
    }}
>
    <span class="radio"></span>
    <span class="title">{title}</span>
</button>

<style>
    .title {
        font-size: var(--text-label);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: hsl(var(--muted-foreground));
        white-space: nowrap;
    }

    .label {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        border: none;
        background: transparent;
        padding: 0;
        margin: 0;
        font: inherit;
        cursor: pointer;
    }

    .label .title {
        transition: color 0.16s ease;
    }

    .label:hover .title,
    .label.active .title {
        color: var(--module-accent);
    }

    .radio {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 16px;
        height: 16px;
        padding: 0;
        border: 1.5px solid hsl(var(--muted-foreground));
        border-radius: 50%;
        background: color-mix(in srgb, hsl(var(--card)) 86%, black 14%);
        cursor: pointer;
        transition:
            border-color 0.16s ease,
            background-color 0.16s ease;
    }

    .radio::after {
        content: '';
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: color-mix(in srgb, hsl(var(--muted-foreground)) 55%, transparent);
        transition:
            background-color 0.16s ease,
            transform 0.16s ease;
    }

    .label:hover .radio {
        border-color: var(--module-accent);
    }

    .label:hover .radio::after {
        background: color-mix(in srgb, var(--module-accent) 70%, transparent);
    }

    .label.active .radio {
        border-color: var(--module-accent);
    }

    .label.active .radio::after {
        background: var(--module-accent);
        transform: scale(1.05);
    }
</style>
