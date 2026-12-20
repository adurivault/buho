<script lang="ts">
    import { page } from '$app/state';
    import { resolve } from '$app/paths';
    import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
    import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';
    import { resolvePage } from '#lib/paths.ts';
    import OwlLogo from './OwlLogo.svelte';
    import Icon from './Icon.svelte';
    import { themeStore, toggleTheme } from '#lib/stores/themeStore.svelte.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { deviceStore } from '#lib/stores/deviceStore.svelte.ts';
    import { railStore, setRailOpen, type RailKind } from '#lib/stores/railStore.svelte.ts';
    import { DATA_MODULES, type ModuleId } from '#lib/data/modules.ts';
    import { sourcesFilling } from '#lib/data/sources/catalog.ts';
    import { SOURCE_HREF } from '#lib/repo.ts';
    import {
        ACROSS_MODULES,
        inGroup,
        moduleEntry,
        moduleGroup,
        pageIsWide,
        pagesOnOffer,
        type NavPage,
    } from '#lib/navigation.ts';

    /**
     * "from Google Timeline, Strava or Garmin Connect".
     *
     * The dataset is the name — matching the header and the /sources column —
     * and the services are read off the catalogue, which already knows that one
     * Garmin export fills three of these. The tooltip says it.
     */
    function feeders(id: ModuleId): string {
        const labels = sourcesFilling(id).map((source) => source.label);
        if (labels.length === 0) return '';
        const last = labels.pop() as string;
        return labels.length ? `${labels.join(', ')} or ${last}` : last;
    }

    /** The modules, each with its pages. */
    const modules = DATA_MODULES.map((module) => ({
        id: module.id,
        group: moduleGroup(module.id),
    }));

    /** The tooltip of a module. */
    function note(id: ModuleId, loaded: boolean): string {
        return `From ${feeders(id)}${loaded ? ' · data loaded' : ''}`;
    }

    const isCurrent = (navPage: NavPage) => page.url.pathname.startsWith(resolvePage(navPage.href));
    const inAcross = $derived(inGroup(ACROSS_MODULES, page.route.id));

    /**
     * Open — glyphs and words, pushing the page aside — on the pages that are
     * read; folded to the glyphs on the wide ones, where it opens over the page
     * on hover instead (`railStore`).
     */
    const kind = $derived<RailKind>(pageIsWide(page.route.id) ? 'wide' : 'reading');
    const open = $derived(railStore.open(kind));

    /**
     * Just folded by its own button, with the pointer still on it: no opening
     * on hover until the pointer has left, or the click would seem to do
     * nothing.
     */
    let resting = $state(false);

    function toggle() {
        if (open) resting = true;
        setRailOpen(kind, !open);
    }
</script>

<aside class="sidebar" class:open class:resting onpointerleave={() => (resting = false)}>
    <!-- The panel is the rail itself. Open, the aside reserves its width and
         the page sits beside it; folded, the aside keeps the glyphs' width and
         the panel opens over the page on hover. Every row keeps its height
         either way, so nothing moves under the pointer as the words appear. -->
    <div class="panel">
        <div class="top">
            <a
                href={resolve('/')}
                class="item logo"
                class:active={page.url.pathname === resolve('/')}
            >
                <span class="glyph" aria-hidden="true"><OwlLogo size={24} /></span>
                <span class="label brand">Buho</span>
            </a>
            <button
                type="button"
                class="toggle"
                onclick={toggle}
                aria-expanded={open}
                aria-label={open ? 'Fold the sidebar' : 'Keep the sidebar open'}
            >
                {#if open}
                    <PanelLeftClose size={18} />
                {:else}
                    <PanelLeftOpen size={18} />
                {/if}
            </button>
        </div>

        <!-- The pages across modules one by one, then each module. The module
             you are in opens to show its pages. A module that holds nothing
             offers only its guide, which reads without data, and its Explorer,
             whose welcome takes the file: its other pages would repeat that
             welcome. -->
        <nav aria-label="Main">
            <ul>
                {#each ACROSS_MODULES.pages as navPage, index (navPage.href)}
                    {@const current = isCurrent(navPage)}
                    <!-- On a phone the bottom bar has room for one of them:
                         the calendar stands for the three, and the page header
                         carries the other two as tabs. -->
                    <li class="across" class:extra={index > 0}>
                        <a
                            href={resolvePage(navPage.href)}
                            class="item nav-link"
                            class:active={current}
                            class:in-group={index === 0 && inAcross}
                            aria-current={current ? 'page' : undefined}
                            aria-describedby="tip-{navPage.href}"
                        >
                            <span class="glyph"><Icon name={navPage.icon} /></span>
                            <span class="label">{navPage.label}</span>
                            <span class="tip" aria-hidden="true">
                                <span id="tip-{navPage.href}">{navPage.description}</span>
                            </span>
                        </a>
                    </li>
                {/each}

                <li class="divider" aria-hidden="true"></li>

                {#each modules as { id, group } (id)}
                    {@const active = inGroup(group, page.route.id)}
                    {@const loaded = dataStore.loaded[id]}
                    {@const pages = pagesOnOffer(group, loaded)}
                    {@const expanded = active && pages.length > 1}
                    <li class="group" class:expanded data-module={id}>
                        <!-- Three states, in rising intensity: grey (nothing
                             imported), the module's colour (it holds data), then
                             the colour on its tinted pill (you're in it). It opens
                             on its guide while it holds nothing, on its Explorer
                             once it does. -->
                        <a
                            href={resolvePage(moduleEntry(id, loaded, !deviceStore.showcase))}
                            class="item nav-link"
                            class:loaded
                            class:active
                            aria-describedby="tip-{id}"
                        >
                            <span class="glyph"><Icon name={group.icon} /></span>
                            <span class="label">{group.label}</span>
                            <span class="tip" aria-hidden="true">
                                <span id="tip-{id}">{note(id, loaded)}</span>
                            </span>
                        </a>
                        {#if expanded}
                            <ul class="pages" aria-label="{group.label} pages">
                                {#each pages as navPage, i (navPage.href)}
                                    {@const current = isCurrent(navPage)}
                                    <li>
                                        <a
                                            href={resolvePage(navPage.href)}
                                            class="item page"
                                            class:active={current}
                                            aria-current={current ? 'page' : undefined}
                                            aria-describedby="tip-{id}-{i}"
                                        >
                                            <span class="glyph">
                                                <Icon name={navPage.icon} size={16} />
                                            </span>
                                            <span class="label">{navPage.label}</span>
                                            <span class="tip" aria-hidden="true">
                                                <span id="tip-{id}-{i}">
                                                    {navPage.description}
                                                </span>
                                            </span>
                                        </a>
                                    </li>
                                {/each}
                            </ul>
                        {/if}
                    </li>
                {/each}
            </ul>
        </nav>

        <div class="foot">
            <a
                href={resolve('sources')}
                class="item reference"
                class:active={page.url.pathname.startsWith(resolve('sources'))}
            >
                <!-- A grid: the page is a table of sources against modules. -->
                <span class="glyph">
                    <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                    >
                        <rect x="3" y="3" width="18" height="18" rx="2" />
                        <path d="M3 9h18M9 9v12" />
                    </svg>
                </span>
                <span class="label">Sources</span>
            </a>

            <a
                href={resolve('faq')}
                class="item faq"
                class:active={page.url.pathname.startsWith(resolve('faq'))}
            >
                <span class="glyph">
                    <svg
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                    >
                        <circle cx="12" cy="12" r="10" />
                        <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                        <path d="M12 17h.01" />
                    </svg>
                </span>
                <span class="label">FAQ</span>
            </a>

            <a href={SOURCE_HREF} class="item source" target="_blank" rel="noopener noreferrer">
                <span class="glyph">
                    <svg
                        width="20"
                        height="20"
                        viewBox="0 0 16 16"
                        fill="currentColor"
                        aria-hidden="true"
                    >
                        <path
                            d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
                        />
                    </svg>
                </span>
                <span class="label">Source code</span>
            </a>

            <button type="button" class="item theme-toggle" onclick={toggleTheme}>
                <span class="glyph">
                    {#if themeStore.theme === 'dark'}
                        <!-- Sun: click to go light -->
                        <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                        >
                            <circle cx="12" cy="12" r="4" />
                            <path
                                d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
                            />
                        </svg>
                    {:else}
                        <!-- Moon: click to go dark -->
                        <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                        </svg>
                    {/if}
                </span>
                <span class="label">
                    {themeStore.theme === 'dark' ? 'Light mode' : 'Dark mode'}
                </span>
            </button>
        </div>
    </div>
</aside>

<style>
    /* What the rail reserves in the row: the glyphs' width folded, the words'
       open. It never animates — one reflow of the page, not a dozen — while
       the panel inside slides over it. */
    .sidebar {
        --rail-open: 13rem;
        position: relative;
        /* Over the pages' sticky headers when it opens over them. */
        z-index: 50;
        flex: none;
        width: var(--nav-rail-size);
    }

    .panel {
        position: absolute;
        inset: 0 auto 0 0;
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        width: var(--nav-rail-size);
        /* 7 + 8 + the border: 40px inside, a glyph's width. */
        padding: 0.75rem 7px 0.75rem 8px;
        border-right: 1px solid hsl(var(--border));
        /* Opaque: folded, it opens over the page. */
        background: color-mix(in srgb, hsl(var(--secondary)) 25%, hsl(var(--background)));
        transition:
            width 0.2s ease,
            box-shadow 0.2s ease;
    }

    @media (min-width: 768px) {
        .sidebar.open,
        .sidebar.open .panel {
            width: var(--rail-open);
        }

        /* Folded: opens over the page when the pointer settles on it — the
           delay lets it cross the rail on the way somewhere else — or when the
           keyboard reaches it. */
        .sidebar:not(.open):has(:focus-visible) .panel {
            width: var(--rail-open);
            box-shadow: 6px 0 24px rgb(0 0 0 / 0.14);
        }
    }

    @media (min-width: 768px) and (hover: hover) {
        .sidebar:not(.open):not(.resting):hover .panel {
            width: var(--rail-open);
            box-shadow: 6px 0 24px rgb(0 0 0 / 0.14);
            transition-delay: 0.2s;
        }
    }

    /* A row: the glyph in a fixed square, then its word, which the panel's
       width reveals or hides. Folded, the word is still there for a screen
       reader — clipped, never removed. */
    .item {
        position: relative;
        flex: none;
        display: flex;
        align-items: center;
        width: 100%;
        height: 40px;
        padding: 0;
        border: none;
        border-radius: var(--radius-md);
        background: transparent;
        color: hsl(var(--muted-foreground));
        font: inherit;
        font-size: var(--text-body);
        text-align: left;
        text-decoration: none;
        cursor: pointer;
        transition:
            color 0.15s,
            background-color 0.15s;
    }

    .glyph {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 100%;
    }

    .label {
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        opacity: 0;
        transition: opacity 0.15s ease;
    }

    .sidebar.open .label,
    .sidebar:has(:focus-visible) .label {
        opacity: 1;
    }

    @media (hover: hover) {
        .sidebar:not(.resting):hover .label {
            opacity: 1;
            transition-delay: 0.25s;
        }
    }

    .top {
        display: flex;
        align-items: center;
    }

    .logo {
        flex: 1 1 auto;
        min-width: 40px;
        color: hsl(var(--muted-foreground));
    }

    .logo:hover,
    .logo.active {
        color: hsl(var(--foreground));
        background-color: hsl(var(--accent));
    }

    .brand {
        font-family: var(--font-display);
        font-size: var(--text-subheading);
        font-weight: 600;
        letter-spacing: -0.01em;
        color: hsl(var(--heading));
    }

    /* Takes what the logo leaves, which folded is nothing: hidden by its
       width, still reachable by the keyboard, which opens the rail. */
    .toggle {
        flex: 0 1 32px;
        min-width: 0;
        height: 32px;
        margin-left: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        border: none;
        border-radius: var(--radius-sm);
        background: transparent;
        color: hsl(var(--muted-foreground));
        cursor: pointer;
        transition:
            color 0.15s,
            background-color 0.15s;
    }

    .toggle :global(svg) {
        flex: none;
    }

    .toggle:hover {
        color: hsl(var(--foreground));
        background-color: hsl(var(--accent));
    }

    /* Without hover there is no opening over the page: the button stays in
       sight under the logo, the one way to the words. */
    @media (min-width: 768px) and (hover: none) {
        .sidebar:not(.open) .top {
            flex-direction: column;
            gap: 0.25rem;
        }
        .sidebar:not(.open) .toggle {
            flex: none;
            width: 40px;
            margin-left: 0;
        }
    }

    nav ul {
        list-style: none;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 0.375rem;
    }

    /* Each entry is its module's scope (`data-module`), so the states
       below are written once instead of seven times over. */

    /* Any entry but the one you're on picks up the neutral pill on hover; the
       active one already has its own tint. */
    .nav-link:not(.active):hover {
        background-color: hsl(var(--accent));
    }

    .nav-link:not(.loaded):not(.active):hover {
        color: hsl(var(--foreground));
    }

    /* Holds data, but isn't the page you're on: the module's colour, with no
       fill — the tint is what sets the active entry apart. */
    .nav-link.loaded:not(.active) {
        color: var(--module-accent);
    }

    .nav-link.loaded:not(.active):hover {
        background-color: var(--module-soft);
    }

    .nav-link.active {
        color: var(--module-accent);
        background-color: var(--module-soft);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--module-accent) 35%, transparent);
    }

    .divider {
        width: calc(100% - 16px);
        height: 1px;
        margin: 2px 8px;
        background: hsl(var(--border));
    }

    /* The pages across modules belong to no module: neutral, as the rest of
       the app's chrome. */
    .across {
        --module-accent: hsl(var(--foreground));
        --module-soft: hsl(var(--accent));
    }

    /* The module you are in, and its pages, on one tinted pill. */
    .group {
        display: flex;
        flex-direction: column;
        gap: 2px;
        border-radius: calc(var(--radius-md) + 2px);
        transition: background-color 0.15s;
    }

    .group.expanded {
        padding-bottom: 4px;
        background-color: var(--module-soft);
    }

    .group.expanded > .nav-link.active {
        background-color: transparent;
        box-shadow: none;
    }

    .pages {
        list-style: none;
        margin: 0;
        padding: 0 4px;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }

    .page {
        height: 28px;
        border-radius: var(--radius-sm);
        font-size: var(--text-small);
    }

    .page .glyph {
        width: 32px;
    }

    .page:hover {
        color: hsl(var(--foreground));
        background-color: hsl(var(--background) / 0.5);
    }

    .page.active {
        color: var(--module-accent);
        background-color: hsl(var(--background));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--module-accent) 45%, transparent);
    }

    /* What an entry holds, beside the panel when the pointer lingers or the
       keyboard lands on it. Its name is already written: this is the line
       after it. The same look as the charts' tooltips. */
    .tip {
        position: absolute;
        left: calc(100% + 14px);
        top: 50%;
        z-index: 200;
        width: max-content;
        max-width: 15rem;
        padding: 0.4rem 0.6rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-sm);
        background: hsl(var(--popover));
        color: hsl(var(--muted-foreground));
        box-shadow: 0 4px 14px rgb(0 0 0 / 0.18);
        font-family: var(--font-sans);
        font-size: var(--text-label);
        line-height: 1.35;
        text-align: left;
        transform: translateY(-50%);
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transition:
            opacity 0.15s,
            visibility 0.15s;
    }

    .item:hover .tip {
        opacity: 1;
        visibility: visible;
        transition-delay: 0.6s;
    }

    .item:focus-visible .tip {
        opacity: 1;
        visibility: visible;
    }

    @media (hover: none) {
        .tip {
            display: none;
        }
    }

    /* Pushed to the bottom: reference pages and settings, not data. */
    .foot {
        margin-top: auto;
        display: flex;
        flex-direction: column;
        gap: 0.375rem;
    }

    .foot .item:hover,
    .foot .item.active {
        color: hsl(var(--foreground));
        background-color: hsl(var(--accent));
    }

    /* A short window: the rows give up a little height rather than run off
       the bottom. */
    @media (min-width: 768px) and (max-height: 820px) {
        .item {
            height: 36px;
        }
        .page {
            height: 26px;
        }
        .panel {
            gap: 0.375rem;
        }
        nav ul,
        .foot {
            gap: 0.25rem;
        }
    }

    /* Mobile: fixed bottom bar */
    @media (max-width: 767px) {
        .sidebar {
            position: fixed;
            bottom: 0;
            left: 0;
            z-index: 100;
            width: 100%;
            height: calc(var(--nav-rail-size) + env(safe-area-inset-bottom, 0px));
        }
        .panel {
            position: static;
            width: 100%;
            height: 100%;
            flex-direction: row;
            justify-content: space-around;
            align-items: center;
            gap: 0;
            /* The extra bottom padding keeps the icons clear of the home indicator. */
            padding: 0.25rem 0.25rem calc(0.25rem + env(safe-area-inset-bottom, 0px));
            border-right: none;
            border-top: 1px solid hsl(var(--border));
            background: hsl(var(--background));
            transition: none;
        }
        .top,
        .foot,
        .sidebar nav,
        .sidebar nav > ul {
            display: contents;
        }
        .item {
            width: 40px;
        }
        /* No room for words, nor for a second level, in a bottom bar: the page
           header carries the group's pages as tabs instead (SourceNav). */
        .label,
        .toggle,
        .divider,
        .extra,
        .sidebar .pages,
        .sidebar .tip {
            display: none;
        }
        /* Ten of them share a phone's width: each gives up a little of its
           40px rather than push the last off the edge. */
        .item,
        .across,
        .group {
            flex: 0 1 40px;
            min-width: 0;
        }
        .across .item,
        .group .item,
        .glyph {
            width: 100%;
        }
        .group.expanded {
            padding-bottom: 0;
            background-color: transparent;
        }
        .group.expanded > .nav-link.active,
        .nav-link.in-group {
            color: var(--module-accent);
            background-color: var(--module-soft);
            box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--module-accent) 35%, transparent);
        }
        /* Ten 40px buttons do not fit across a 390px phone. These three give
           way: the theme already follows the phone's own setting, and the FAQ
           and the source code are at the foot of the landing page. */
        .faq,
        .source,
        .theme-toggle {
            display: none;
        }
    }
</style>
