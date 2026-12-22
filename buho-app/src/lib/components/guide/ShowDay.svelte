<script lang="ts">
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';

    /** After a sentence that names a day: opens it in the day's figure. */
    interface Props {
        date: string;
        /** What else the figure is set to. */
        onShow?: () => void;
    }

    let { date, onShow }: Props = $props();

    const { guide } = getGuideContext();
</script>

<button
    type="button"
    onclick={() => {
        onShow?.();
        guide.openDay(date);
    }}
>
    Show that day
</button>

<style>
    button {
        margin-left: 0.25rem;
        padding: 0.15rem 0.7rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
        vertical-align: middle;
    }

    button:hover {
        border-color: var(--module-accent);
    }
</style>
