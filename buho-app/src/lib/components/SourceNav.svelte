<script lang="ts">
    import { page } from '$app/state';
    import { resolvePage } from '#lib/paths.ts';
    import type { NavGroup, NavPage } from '#lib/navigation.ts';

    /**
     * A group's pages as tabs, for phones only: there the rail is a bottom bar
     * with no room for a second level. On a wider screen the rail opens the
     * group to list the same pages (AppSidebar), so these tabs step aside.
     *
     * `pages` narrows the group to the ones on offer (`pagesOnOffer`), as the
     * rail does for a module that holds nothing.
     */
    let { group, pages = group.pages }: { group: NavGroup; pages?: NavPage[] } = $props();

    const tabs = $derived(
        pages.map((navPage) => ({ label: navPage.label, href: resolvePage(navPage.href) }))
    );

    function isActive(href: string): boolean {
        return page.url.pathname.startsWith(href);
    }

    let nav = $state<HTMLElement | null>(null);
    let navWidth = $state(0);

    // On a phone the tabs can run past their room and scroll: keep the one
    // you are on in sight, on arrival and whenever the room changes (the
    // header's pill appears once something is loaded).
    $effect(() => {
        void page.url.pathname;
        void navWidth;
        const active = nav?.querySelector<HTMLElement>('.tab.active');
        if (!nav || !active) return;
        const box = nav.getBoundingClientRect();
        const tab = active.getBoundingClientRect();
        // The switcher's own padding, so the tab does not sit flush on its edge.
        const inset = 3;
        if (tab.right > box.right - inset) nav.scrollLeft += tab.right - box.right + inset;
        else if (tab.left < box.left + inset) nav.scrollLeft -= box.left - tab.left + inset;
    });
</script>

<nav
    class="mode-switcher"
    aria-label="{group.label} pages"
    bind:this={nav}
    bind:clientWidth={navWidth}
>
    {#each tabs as tab (tab.href)}
        <a
            href={tab.href}
            class="tab"
            class:active={isActive(tab.href)}
            aria-current={isActive(tab.href) ? 'page' : undefined}
        >
            {tab.label}
        </a>
    {/each}
</nav>

<style>
    @media (min-width: 768px) {
        .mode-switcher {
            display: none !important;
        }
    }

    /* Segmented pill toggle, shared by every group's header on a phone. The
       active-tab colour is the module's own (`--module-accent`, from the
       page's scope). */
    .mode-switcher {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        padding: 3px;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        background: hsl(var(--secondary) / 0.4);
    }

    .tab {
        padding: 0.25rem 1.1rem;
        border-radius: var(--radius-pill);
        font-size: var(--text-body);
        color: hsl(var(--muted-foreground));
        text-decoration: none;
        transition:
            color 0.15s,
            background-color 0.15s;
    }

    .tab:hover {
        color: hsl(var(--foreground));
    }

    .tab.active {
        color: var(--module-accent);
        background: var(--module-soft);
        font-weight: 600;
    }

    /* Three tabs and an import control have to share a phone's width. The tabs
       give up their generous side padding rather than a letter of their names,
       and the switcher scrolls rather than pushing the control off the row. */
    @media (max-width: 767px) {
        .mode-switcher {
            max-width: 100%;
            overflow-x: auto;
            scrollbar-width: none;
        }

        .mode-switcher::-webkit-scrollbar {
            display: none;
        }

        .tab {
            padding: 0.25rem 0.6rem;
            font-size: var(--text-small);
            white-space: nowrap;
        }
    }
</style>
