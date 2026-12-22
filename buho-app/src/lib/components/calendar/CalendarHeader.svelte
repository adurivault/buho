<script lang="ts">
    /**
     * The header of the pages across modules (the calendar, the timelapse, the
     * replay and Spotify Mapped): the page's title, the group's pages as tabs on a phone,
     * the page's own controls (the calendar's year picker), and what is loaded.
     */
    import type { Snippet } from 'svelte';
    import Icon from '#lib/components/Icon.svelte';
    import type { IconName } from '#lib/components/icons.ts';
    import SourceNav from '#lib/components/SourceNav.svelte';
    import { ACROSS_MODULES } from '#lib/navigation.ts';
    import CalendarPill from './CalendarPill.svelte';

    interface Props {
        title: string;
        icon: IconName;
        /** Whether anything is loaded: before that, there is nothing to control or report. */
        anyLoaded: boolean;
        /** Whether an import is running, which the pill reports before anything is loaded. */
        importing: boolean;
        onAdd: () => void;
        /** The page's controls, in the middle of the header. */
        children?: Snippet;
    }

    let { title, icon, anyLoaded, importing, onAdd, children }: Props = $props();
</script>

<header class="calendar-header">
    <div class="start">
        <span class="title"><Icon name={icon} size={18} />{title}</span>
        <SourceNav group={ACROSS_MODULES} />
    </div>

    {#if anyLoaded && children}
        <div class="controls">
            {@render children()}
        </div>
    {:else}
        <span class="spacer"></span>
    {/if}

    <!-- Nothing to report before anything is loaded: the page's drop zone
         is the way in. -->
    {#if anyLoaded || importing}
        <div class="header-end">
            <CalendarPill {onAdd} />
        </div>
    {/if}
</header>

<style>
    .calendar-header {
        position: sticky;
        top: 0;
        z-index: 30;
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        gap: 0.5rem 1.25rem;
        min-height: 52px;
        padding: 0.375rem 1rem;
        border-bottom: 1px solid hsl(var(--border));
        background: hsl(var(--background) / 0.9);
        backdrop-filter: blur(8px);
    }

    .start {
        display: flex;
        align-items: center;
        gap: 0.9rem;
    }

    .title {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-family: var(--font-display);
        font-size: var(--text-subheading);
        font-weight: 600;
        letter-spacing: -0.01em;
        color: hsl(var(--heading));
        white-space: nowrap;
    }

    /* One line, always: the year strip gives way and scrolls. */
    .controls {
        display: flex;
        align-items: center;
        gap: 14px;
        min-width: 0;
    }

    .header-end {
        justify-self: end;
    }

    /* A phone's width holds the tabs and the pill, as the module headers do:
       the tabs name the page, so the title gives them its room, and they
       scroll rather than push the pill off the row. The page's controls take
       a row of their own under them. */
    @media (max-width: 767px) {
        .calendar-header {
            grid-template-columns: minmax(0, 1fr) auto;
            grid-template-areas: 'start end' 'controls controls';
            gap: 0.5rem;
            padding-inline: 0.6rem;
        }

        .start {
            grid-area: start;
            min-width: 0;
        }

        .title,
        .spacer {
            display: none;
        }

        .controls {
            grid-area: controls;
        }

        .header-end {
            grid-area: end;
        }
    }
</style>
