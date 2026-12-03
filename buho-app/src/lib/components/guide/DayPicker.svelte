<script lang="ts">
    /**
     * The day a guide's day step shows, with a step back and a step forward
     * through the days the export holds.
     */
    interface Props {
        /** Every day there is, `YYYY-MM-DD`, in order. */
        days: string[];
        day: string;
        onChange: (day: string) => void;
    }

    let { days, day, onChange }: Props = $props();

    const index = $derived(days.indexOf(day));

    const label = $derived.by(() => {
        const parsed = new Date(`${day}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) return day;
        return parsed.toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    });
</script>

<div class="day-picker">
    <button
        type="button"
        onclick={() => onChange(days[index - 1])}
        disabled={index <= 0}
        aria-label="Previous day"
    >
        ←
    </button>
    <span class="day">{label}</span>
    <button
        type="button"
        onclick={() => onChange(days[index + 1])}
        disabled={index < 0 || index >= days.length - 1}
        aria-label="Next day"
    >
        →
    </button>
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
