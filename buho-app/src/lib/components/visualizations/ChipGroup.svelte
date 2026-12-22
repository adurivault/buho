<script lang="ts" generics="T extends string | number">
    /** One choice among a few, as a row of small chips: a speed, a colouring. */
    interface Props {
        label: string;
        options: ReadonlyArray<{ key: T; label: string }>;
        value: T;
        onPick: (key: T) => void;
    }

    let { label, options, value, onPick }: Props = $props();
</script>

<div class="chips" role="group" aria-label={label}>
    {#each options as option (option.key)}
        <button
            type="button"
            class="chip-btn small"
            aria-pressed={value === option.key}
            onclick={() => onPick(option.key)}
        >
            {option.label}
        </button>
    {/each}
</div>
