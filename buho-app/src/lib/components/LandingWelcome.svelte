<script lang="ts">
    import { goto } from '$app/navigation';
    import { page } from '$app/state';
    import ModuleEmptyState from '#lib/components/ModuleEmptyState.svelte';
    import type { DataModule } from '#lib/data/modules.ts';
    import { resolvePage } from '#lib/paths.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';

    /**
     * The module's welcome at the top of the page it opens on, its guide, for
     * as long as it holds nothing: what the module is and the questions it
     * answers, where the file goes, and the Explorer as the demo draws it. The
     * same welcome as the empty Explorer's.
     *
     * The guide starts right under it, so arriving on a module is not a bare
     * welcome screen: the reader can already scroll on and see what an export
     * becomes.
     */
    interface Props {
        module: DataModule;
    }

    let { module }: Props = $props();

    /*
     * Told by the route, not the address: the guide is rendered on the server,
     * where addresses resolve relative to the page, and a welcome missing from
     * that HTML would push the guide down once the page came to life.
     */
    const landing = $derived.by(() => {
        const route = page.route.id;
        const home = `/${module.href}`;
        return route === home || !!route?.startsWith(`${home}/`);
    });
    const ready = $derived(dataStore.loaded[module.id] && !dataStore.isLoading);

    /**
     * The sample is one service's export: Spotify's plays, not Deezer's. From
     * another service's guide, the sample opens the guide that reads it, which
     * is the one the module's address picks once something is loaded.
     */
    function showSample() {
        const href = resolvePage(module.href);
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved just above
        if (page.url.pathname !== href) void goto(href);
    }
</script>

{#if landing && !ready}
    <section class="landing-welcome" aria-label={module.label}>
        <ModuleEmptyState {module} onSampleLoaded={showSample} />
    </section>
{/if}

<style>
    /* Where the guide starts under it. */
    .landing-welcome {
        display: flex;
        border-bottom: 1px solid hsl(var(--border));
    }
</style>
