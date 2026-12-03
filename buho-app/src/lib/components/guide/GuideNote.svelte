<script lang="ts">
    import type { Snippet } from 'svelte';

    /**
     * What the reader's own export says, set apart from the prose around it:
     * the prose holds for every export, this holds for theirs.
     */
    interface Props {
        label?: string;
        children: Snippet;
    }

    let { label = 'In your export', children }: Props = $props();
</script>

<aside class="guide-note">
    <span class="label">{label}</span>
    <p>{@render children()}</p>
</aside>

<style>
    .guide-note {
        max-width: var(--guide-prose, 40rem);
        padding: 0.85rem 1rem 0.9rem;
        border-left: 3px solid var(--module-accent);
        border-radius: 0 var(--radius-md) var(--radius-md) 0;
        background: var(--module-soft);
    }

    .label {
        display: block;
        margin-bottom: 0.25rem;
        font-size: var(--text-label);
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--module-accent);
    }

    p {
        margin: 0;
        font-size: var(--text-body);
        line-height: 1.6;
        color: hsl(var(--foreground) / 0.88);
    }
</style>
