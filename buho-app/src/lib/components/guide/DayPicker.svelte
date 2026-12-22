<script lang="ts">
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { formatFullDay } from '#lib/utils/dates.ts';

    /**
     * The day a guide's day step shows, with a step back and a step forward
     * through the days the export holds.
     */
    const { guide } = getGuideContext();
    const index = $derived(guide.day === null ? -1 : guide.dayList.indexOf(guide.day));
</script>

{#snippet step(delta: 1 | -1, label: string, arrow: string)}
    {@const day = guide.dayList[index + delta]}
    <button
        type="button"
        onclick={() => guide.pickDay(day)}
        disabled={index < 0 || day === undefined}
        aria-label={label}
    >
        {arrow}
    </button>
{/snippet}

<div class="day-picker">
    {@render step(-1, 'Previous day', '←')}
    <span class="day">{guide.day === null ? '' : formatFullDay(guide.day)}</span>
    {@render step(1, 'Next day', '→')}
</div>

<style>
    .day-picker {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-bottom: 0.5rem;
    }

    button {
        width: 2rem;
        height: 2rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    button:hover:not(:disabled) {
        border-color: var(--module-accent);
    }

    button:disabled {
        opacity: 0.4;
        cursor: default;
    }

    .day {
        font-weight: 600;
        color: hsl(var(--foreground));
    }
</style>
