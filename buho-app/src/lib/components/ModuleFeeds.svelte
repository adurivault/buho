<script lang="ts">
    import { resolve } from '$app/paths';
    import Icon from '#lib/components/Icon.svelte';
    import NetworkIcon from '#lib/components/NetworkIcon.svelte';
    import type { CatalogSource } from '#lib/data/sources/catalog.ts';

    /**
     * Where a module's file comes from: the exports that fill it, each linking
     * to its how-to, with how long it takes to arrive.
     *
     * The module's welcome shows it under the drop zone, and a phone's poster
     * in place of the welcome: asking for an export is something a phone does
     * perfectly well, so it is never left behind "explore anyway".
     *
     * With one export it is a sentence naming it and its wait. With several
     * there is a choice to make, and chips make it better than a sentence
     * listing three services.
     */
    interface Props {
        /** The exports that fill the module, soonest first (`sourcesFilling`). */
        sources: CatalogSource[];
    }

    let { sources }: Props = $props();

    const only = $derived(sources.length === 1 ? sources[0] : null);
</script>

<div class="feeds">
    {#if only?.local}
        <p>
            Nothing to request:
            <a href={resolve('/sources/[source]', { source: only.id })}>{only.label}</a> keeps its library
            on your Mac.
        </p>
    {:else if only}
        <p>
            Request the export from
            <a href={resolve('/sources/[source]', { source: only.id })}>{only.label}</a>. It takes
            {only.delay.toLowerCase()}.
        </p>
    {:else}
        <p>Request the export from:</p>
        <ul>
            {#each sources as source (source.id)}
                <li>
                    <a href={resolve('/sources/[source]', { source: source.id })}>
                        {#if source.network}
                            <NetworkIcon network={source.network} size={14} />
                        {:else}
                            <Icon name={source.icon} size={14} />
                        {/if}
                        <span>{source.label}</span>
                        <span class="wait">{source.delay.toLowerCase()}</span>
                    </a>
                </li>
            {/each}
        </ul>
    {/if}
</div>

<style>
    .feeds {
        font-size: var(--text-body);
        line-height: 1.6;
        color: hsl(var(--muted-foreground));
    }

    p {
        margin: 0;
    }

    p a {
        color: hsl(var(--foreground));
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    p a:hover {
        text-decoration-thickness: 2px;
    }

    ul {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        margin: 0.5rem 0 0;
        padding: 0;
        list-style: none;
    }

    li a {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.3rem 0.7rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        background: hsl(var(--card));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        text-decoration: none;
        transition: border-color 0.15s;
    }

    li a:hover {
        border-color: hsl(var(--foreground) / 0.45);
    }

    .wait {
        color: hsl(var(--muted-foreground));
        font-size: var(--text-label);
    }
</style>
