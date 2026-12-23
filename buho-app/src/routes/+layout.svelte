<script lang="ts">
    import { onMount } from 'svelte';
    import { page } from '$app/state';
    import '../app.css';
    import AppSidebar from '#lib/components/AppSidebar.svelte';
    import DropOverlay from '#lib/components/DropOverlay.svelte';
    import UpdateNotice from '#lib/components/UpdateNotice.svelte';
    import { initErrorTracking } from '#lib/analytics.ts';
    import { tabTitle } from '#lib/navigation.ts';
    import { initStaleChunkRecovery } from '#lib/stores/appUpdate.svelte.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { initTheme } from '#lib/stores/themeStore.svelte.ts';

    let { children } = $props();

    /* The tab's name on the app's own pages, from the rail's labels. The guides
       and the pages written to be found set theirs, with the rest of their
       head (`Seo`). */
    const title = $derived(tabTitle(page.route.id));

    // DuckDB boots on demand (`initDuckDB` in #lib/data/db), never with the page.
    onMount(() => {
        initTheme();
        initErrorTracking();
        initStaleChunkRecovery(() => dataStore.holdsOwnData);
    });

    /* Nothing imported outlives the tab, so the browser asks before closing it.
       Listened to only while there is something to lose: the mere listener keeps
       some browsers from restoring the page on Back. */
    $effect(() => {
        if (!dataStore.unsaved) return;
        const ask = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', ask);
        return () => window.removeEventListener('beforeunload', ask);
    });
</script>

<svelte:head>
    {#if title}<title>{title}</title>{/if}
</svelte:head>

<!-- Mounted once, at the root: the drop zone is the window, on every route. -->
<DropOverlay />
<UpdateNotice />

<div class="app-container">
    <AppSidebar />
    <main class="main-content">
        {@render children()}
    </main>
</div>

<style>
    .app-container {
        display: flex;
        /* Dynamic viewport units: on a phone `100vh` is the height with the
		   browser's URL bar retracted, so a full-height page is taller than the
		   screen until you scroll. */
        height: 100vh;
        height: 100dvh;
    }

    .main-content {
        flex-grow: 1;
        position: relative; /* For overlay */
        overflow-y: auto;
    }

    /* The rail leaves the flex row and becomes a fixed bottom bar at this width
	   (see AppSidebar), so it takes no space of its own: the scroller has
	   to reserve it, or the last 56px of every page sit underneath it. */
    @media (max-width: 767px) {
        .main-content {
            padding-bottom: calc(var(--nav-rail-size) + env(safe-area-inset-bottom, 0px));
        }
    }
</style>
