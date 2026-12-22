<script lang="ts" module>
    /**
     * How far down each page was left, by address: the guides are long, and
     * coming back from the Explorer should not send the reader to the top.
     */
    const left = new Map<string, number>();
</script>

<script lang="ts">
    import type { Snippet } from 'svelte';
    import { afterNavigate, beforeNavigate } from '$app/navigation';
    import { moduleById, type ModuleId } from '#lib/data/modules.ts';
    import { moduleGroup, pagesOnOffer } from '#lib/navigation.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import HandheldGate from '#lib/components/handheld/HandheldGate.svelte';
    import Icon from '#lib/components/Icon.svelte';
    import ImportPill from '#lib/components/ImportPill.svelte';
    import ImportStatus from '#lib/components/ImportStatus.svelte';
    import LandingWelcome from '#lib/components/LandingWelcome.svelte';
    import SourceNav from '#lib/components/SourceNav.svelte';

    /**
     * What every page of a module is laid out in: its name, the way to its
     * other pages and what is loaded over the page, which scrolls on its own.
     * Until something is loaded the page is the module's welcome.
     */
    interface Props {
        id: ModuleId;
        children: Snippet;
    }

    let { id, children }: Props = $props();

    const module = $derived(moduleById(id));
    const group = $derived(moduleGroup(id));
    const tabs = $derived(pagesOnOffer(group, dataStore.loaded[id]));

    let content: HTMLElement;

    beforeNavigate(({ from }) => {
        if (from) left.set(from.url.pathname, content.scrollTop);
    });
    afterNavigate(({ from, to }) => {
        // A link to a part of the same page scrolls there by itself.
        if (!to || to.url.hash || from?.url.pathname === to.url.pathname) return;
        content.scrollTop = left.get(to.url.pathname) ?? 0;
    });
</script>

<div class="module-shell" data-module={module.id}>
    <header class="module-header" class:bare={tabs.length < 2}>
        <div class="header-left">
            <span class="source-title">
                <Icon name={module.icon} size={18} />{module.label}
            </span>
        </div>

        <!-- Until something is loaded the views all show the same welcome,
             but for a guide that reads without data: only those are offered. -->
        <div class="header-center">
            {#if tabs.length > 1}
                <SourceNav {group} pages={tabs} />
            {/if}
        </div>

        <div class="header-right">
            <ImportPill {module} />
        </div>
    </header>

    <ImportStatus />

    <div class="module-content" bind:this={content}>
        <!-- On the guide the module opens on, while it holds nothing. -->
        <LandingWelcome {module} />
        <HandheldGate {module}>{@render children()}</HandheldGate>
    </div>
</div>

<style>
    .module-shell {
        display: flex;
        flex-direction: column;
        height: 100%;
    }

    .module-content {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
    }

    .module-header {
        flex: none;
        z-index: 30;
        display: grid;
        grid-template-columns: 1fr auto 1fr;
        align-items: center;
        gap: 1rem;
        min-height: 52px;
        padding: 0.375rem 1rem;
        border-bottom: 1px solid hsl(var(--border));
        background: hsl(var(--background) / 0.85);
        backdrop-filter: blur(8px);
    }

    .header-left {
        display: flex;
        align-items: center;
        min-width: 0;
    }

    /* The dataset's name in the heading face, after its glyph in the module's
       colour. */
    .source-title {
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-family: var(--font-display);
        font-size: var(--text-subheading);
        font-weight: 600;
        letter-spacing: -0.01em;
        color: hsl(var(--heading));
    }

    .source-title :global(svg) {
        color: var(--module-accent);
    }

    .header-center {
        justify-self: center;
    }

    .header-right {
        justify-self: end;
    }

    /* Two items on a phone, so two columns: the switcher takes what is left over and the import
       control keeps its natural width. */
    @media (max-width: 767px) {
        .module-header {
            grid-template-columns: minmax(0, 1fr) auto;
            gap: 0.5rem;
            padding-inline: 0.6rem;
        }
        /* Holds nothing but the title, which the switcher already names; an
           empty module has no switcher, so it keeps the title instead. */
        .module-header:not(.bare) .header-left {
            display: none;
        }
        .bare .header-center {
            display: none;
        }
        .header-center {
            justify-self: start;
            min-width: 0;
        }
    }
</style>
