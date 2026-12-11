<script lang="ts">
    import { resolve } from '$app/paths';
    import CirclePlay from '@lucide/svelte/icons/circle-play';
    import DropZone from '#lib/components/DropZone.svelte';
    import Icon from '#lib/components/Icon.svelte';
    import NetworkIcon from '#lib/components/NetworkIcon.svelte';
    import { sourcesFilling } from '#lib/data/sources/catalog.ts';
    import type { DataModule } from '#lib/data/modules.ts';

    /**
     * The way into a guide read before any export is loaded: drop one here,
     * request one from the service, or draw the page with the sample.
     *
     * Kept under the lede rather than in front of it. A reader who arrived from
     * a search came to learn what the export holds; the page answers that first
     * and offers the file second.
     *
     * A module filled from files already on the disk (the Photos library) has
     * nothing to request: the zone names what to drop and where it is, and the
     * line under it points to the how-to instead.
     */
    interface Props {
        module: DataModule;
        onSample?: () => void;
        sampling?: boolean;
    }

    let { module, onSample, sampling = false }: Props = $props();

    const sources = $derived(sourcesFilling(module.id));

    /** The one source, when it is files on the disk rather than an export. */
    const local = $derived(sources.length === 1 && sources[0].local ? sources[0] : null);
    const dropTitle = $derived(
        local?.local
            ? `Drop your ${local.local.name} to draw them`
            : 'Drop your export to draw them'
    );
</script>

<div class="start">
    <p class="why">
        The figures on this page are drawn from your own {local ? 'library' : 'export'}, inside this
        tab. Nothing is uploaded.
    </p>

    <DropZone surface="module" title={dropTitle} hint={local?.local?.where} />

    <div class="ways">
        {#if onSample}
            <button class="sample" type="button" onclick={onSample} disabled={sampling}>
                <CirclePlay size={16} strokeWidth={1.75} aria-hidden="true" />
                {sampling ? 'Building the sample…' : 'Use the sample instead'}
            </button>
        {/if}
        {#if local}
            <p class="request">
                Nothing to request: it is already on your Mac. Where to find it:
                <a href={resolve('/sources/[source]', { source: local.id })}>
                    <Icon name={local.icon} size={13} />{local.label}
                </a>.
            </p>
        {:else}
            <p class="request">
                No export yet? Request it from
                {#each sources as source, index (source.id)}{index === 0
                        ? ' '
                        : index === sources.length - 1
                          ? ' or '
                          : ', '}<a href={resolve('/sources/[source]', { source: source.id })}>
                        {#if source.network}<NetworkIcon
                                network={source.network}
                                size={13}
                            />{:else}<Icon name={source.icon} size={13} />{/if}{source.label}
                    </a>{/each}.
            </p>
        {/if}
    </div>
</div>

<style>
    .start {
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
        max-width: var(--guide-prose, 40rem);
        padding: 1.25rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
        background: hsl(var(--card));
    }

    .why {
        margin: 0;
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
    }

    .ways {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.75rem 1.25rem;
    }

    .sample {
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.45rem 0.9rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        font-weight: 500;
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .sample :global(svg) {
        color: var(--module-accent);
    }

    .sample:hover:not(:disabled) {
        border-color: var(--module-accent);
    }

    .sample:disabled {
        cursor: progress;
        opacity: 0.7;
    }

    .request {
        margin: 0;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .request a {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        color: hsl(var(--foreground));
        text-decoration: underline;
        text-decoration-color: hsl(var(--border-strong));
        text-underline-offset: 3px;
    }
</style>
