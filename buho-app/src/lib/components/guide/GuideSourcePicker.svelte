<script lang="ts" module>
    export interface SourceOption {
        id: string;
        label: string;
        href: string;
        /** Messages, plays… of this service that are loaded, to say where the reader's data is. */
        count?: number;
    }
</script>

<script lang="ts">
    /**
     * The services a module's guide is written for, one guide each: links, so
     * every guide has an address of its own a search can find, laid out like
     * the measure toggles so it reads as a choice.
     */
    interface Props {
        options: SourceOption[];
        /** The service of the guide on screen. */
        current: string;
        /** The list's accessible name. */
        label: string;
    }

    let { options, current, label }: Props = $props();
</script>

<nav class="picker" aria-label={label}>
    {#each options as option (option.id)}
        <a
            class="option"
            class:active={option.id === current}
            href={option.href}
            aria-current={option.id === current ? 'page' : undefined}
        >
            <!-- The space after the label stays in the text, for a screen reader to
             pause on; the flex layout spaces the two on screen. -->
            {option.label}
            {#if option.count}<span class="count">{option.count.toLocaleString()}</span>{/if}
        </a>
    {/each}
</nav>

<style>
    .picker {
        display: inline-flex;
        align-self: flex-start;
        max-width: 100%;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-md);
        overflow: hidden;
        background: hsl(var(--background));
    }

    .option {
        display: inline-flex;
        align-items: baseline;
        gap: 0.4rem;
        padding: 0.4rem 0.8rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
        text-decoration: none;
        border-left: 1px solid hsl(var(--border));
        transition:
            color 0.18s ease,
            background-color 0.18s ease;
    }

    .option:first-child {
        border-left: none;
    }

    .option:hover {
        color: hsl(var(--foreground));
    }

    .option.active {
        color: hsl(var(--background));
        background: var(--module-accent);
        font-weight: 600;
    }

    .count {
        font-size: var(--text-label);
        font-variant-numeric: tabular-nums;
        font-weight: 400;
        opacity: 0.75;
    }

    /* On a phone the counts go under their names, so three services still fit across. */
    @media (max-width: 480px) {
        .option {
            flex-direction: column;
            align-items: center;
            gap: 0;
            padding: 0.35rem 0.7rem;
        }

        .count {
            line-height: 1.3;
        }
    }
</style>
