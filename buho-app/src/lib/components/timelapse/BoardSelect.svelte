<script lang="ts" generics="T extends string">
    /**
     * What a tile shows, among a few: the choice in plain text with the
     * browser's own list over it, so an export prints it like any other text.
     */
    import { ChevronDown } from '@lucide/svelte';

    interface Props {
        label: string;
        options: ReadonlyArray<{ key: T; label: string }>;
        value: T;
        onPick: (key: T) => void;
    }

    let { label, options, value, onPick }: Props = $props();
</script>

<span class="pick">
    <span class="shown">{options.find((option) => option.key === value)?.label}</span>
    <ChevronDown size={12} aria-hidden="true" data-export-hide />
    <select
        aria-label={label}
        {value}
        data-export-hide
        onchange={(event) => onPick(event.currentTarget.value as T)}
    >
        {#each options as option (option.key)}
            <option value={option.key}>{option.label}</option>
        {/each}
    </select>
</span>

<style>
    .pick {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 3px;
        min-width: 0;
        font-size: var(--text-label);
        color: hsl(var(--muted-foreground));
    }

    .pick:hover,
    .pick:focus-within {
        color: hsl(var(--foreground));
    }

    .pick:focus-within {
        outline: 2px solid hsl(var(--ring));
        outline-offset: 2px;
        border-radius: 2px;
    }

    .shown {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    select {
        position: absolute;
        inset: 0;
        width: 100%;
        opacity: 0;
        cursor: pointer;
    }
</style>
