<script lang="ts">
    import Activity from '@lucide/svelte/icons/activity';
    import BedDouble from '@lucide/svelte/icons/bed-double';
    import BookOpen from '@lucide/svelte/icons/book-open';
    import Calendar from '@lucide/svelte/icons/calendar';
    import ChartNoAxesColumn from '@lucide/svelte/icons/chart-no-axes-column';
    import CirclePlay from '@lucide/svelte/icons/circle-play';
    import FastForward from '@lucide/svelte/icons/fast-forward';
    import FoldedMap from '@lucide/svelte/icons/map';
    import Clapperboard from '@lucide/svelte/icons/clapperboard';
    import Flower from '@lucide/svelte/icons/flower';
    import Footprints from '@lucide/svelte/icons/footprints';
    import Heart from '@lucide/svelte/icons/heart';
    import ImageIcon from '@lucide/svelte/icons/image';
    import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
    import ListMusic from '@lucide/svelte/icons/list-music';
    import Music from '@lucide/svelte/icons/music';
    import Triangle from '@lucide/svelte/icons/triangle';
    import Trophy from '@lucide/svelte/icons/trophy';
    import ScanFace from '@lucide/svelte/icons/scan-face';
    import Waypoints from '@lucide/svelte/icons/waypoints';
    import type { IconName } from './icons';

    /**
     * One of the glyphs standing for a source or a dataset, drawn inline so the
     * app never fetches a remote asset. Stroke-based and inheriting
     * `currentColor`, like {@link NetworkIcon} — these identify a thing, they
     * aren't brand reproductions.
     *
     * Shared by the sidebar and the /sources page, which have to agree: the
     * page explains what lights up in the sidebar, and two drawings of the
     * same thing would quietly drift apart.
     *
     * Lucide covers most of them. Its icons are built on the same 24-unit grid
     * with the same stroke, so they sit beside the hand-drawn ones without
     * looking imported.
     */
    interface Props {
        name: IconName;
        size?: number;
    }

    let { name, size = 20 }: Props = $props();
</script>

{#if name === 'music-note'}
    <!-- The Listening dataset is a note, not a service mark: several services feed
         it, and none of them owns it. -->
    <Music {size} />
{:else if name === 'lastfm'}
    <!-- Last.fm plays nothing — it keeps the log of what everything else played,
         so its mark is the list, not a player. -->
    <ListMusic {size} />
{:else if name === 'clapperboard'}
    <!-- The Watching dataset: films and series, whoever streamed them. -->
    <Clapperboard {size} />
{:else if name === 'footprints'}
    <Footprints {size} />
{:else if name === 'heartbeat'}
    <!-- A trace, not a heart: the dataset is what the watch measured while it
         was worn — pulse, breath, stress — not one organ. -->
    <Activity {size} />
{:else if name === 'bed'}
    <BedDouble {size} />
{:else if name === 'calendar'}
    <Calendar {size} />
{:else if name === 'circle-play'}
    <!-- The replay: the days played back. -->
    <CirclePlay {size} />
{:else if name === 'fast-forward'}
    <!-- The timelapse: the whole history, played quickly. -->
    <FastForward {size} />
{:else if name === 'folded-map'}
    <!-- Spotify Mapped: the plays laid out on the map. -->
    <FoldedMap {size} />
{:else if name === 'layout-dashboard'}
    <!-- An Explorer: its panels side by side. -->
    <LayoutDashboard {size} />
{:else if name === 'book-open'}
    <!-- A guide: read from top to bottom. -->
    <BookOpen {size} />
{:else if name === 'chart-no-axes-column'}
    <!-- A module's other charts: the ones the guide and the Explorer left out. -->
    <ChartNoAxesColumn {size} />
{:else if name === 'trophy'}
    <!-- Photos' scores: its pictures ranked, the first of each score shown. -->
    <Trophy {size} />
{:else if name === 'scan-face'}
    <!-- Photos' faces: each one a face it found, not a person. -->
    <ScanFace {size} />
{:else if name === 'garmin'}
    <!-- Garmin's mark is a triangle; the footprints are the step data, which is
         only one of the two things its export carries. -->
    <Triangle {size} />
{:else if name === 'dawarich'}
    <!-- Positions one after the other, joined: all Dawarich keeps of a day. -->
    <Waypoints {size} />
{:else if name === 'image'}
    <!-- The Photos dataset is a picture, whatever library it was kept in. -->
    <ImageIcon {size} />
{:else if name === 'flower'}
    <!-- Apple Photos' mark is a flower of overlapping petals; the plain flower
         reads as it at 18px without copying it. -->
    <Flower {size} />
{:else if name === 'apple-health'}
    <!-- Apple Health's mark is a heart. The Health *dataset* is a trace, so the
         two never share a glyph. -->
    <Heart {size} />
{:else}
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
    >
        {#if name === 'spotify'}
            <circle cx="12" cy="12" r="10" />
            <path d="M8 15c2-1 6-1 8 0" />
            <path d="M7 11.5c3-1.5 7-1.5 10 0" />
            <path d="M6 8c4-2 8-2 12 0" />
        {:else if name === 'apple-music'}
            <!-- Two notes joined, on a tile: the note alone is the dataset. -->
            <rect x="2.5" y="2.5" width="19" height="19" rx="5" />
            <path d="M9.5 15.5V8.2l6.5-1.4v7.2" />
            <circle cx="8" cy="15.5" r="1.5" />
            <circle cx="14.5" cy="14" r="1.5" />
        {:else if name === 'netflix'}
            <!-- An N of three bars, as its mark is folded. -->
            <path d="M7 21V3l10 18V3" />
        {:else if name === 'prime-video'}
            <!-- Something to play, over Amazon's smiling arrow. -->
            <path d="M9.5 3.5v8l6.5-4z" />
            <path d="M3 15.5c5.5 4.5 11.5 4.5 17 .5" />
            <path d="M16.5 15h4v4" />
        {:else if name === 'apple-tv'}
            <!-- The two letters of its mark, on a tile like Apple Music's notes. -->
            <rect x="2.5" y="4.5" width="19" height="15" rx="4.5" />
            <path d="M8.5 8.5v5a1.5 1.5 0 0 0 1.5 1.5h.5" />
            <path d="M6.5 10.8h4" />
            <path d="m13 10.8 2.2 4.2 2.2-4.2" />
        {:else if name === 'fitbit'}
            <!-- Rows of dots, growing to the middle and shrinking again. -->
            <path
                d="M5 12h.01M10 7h.01M10 12h.01M10 17h.01M15 3.5h.01M15 8h.01M15 12h.01M15 16h.01M15 20.5h.01M20 12h.01"
            />
        {:else if name === 'oura'}
            <!-- The ring, with the short bar its mark has on top. -->
            <circle cx="12" cy="13.5" r="8" />
            <path d="M9 2.5h6" />
        {:else if name === 'deezer'}
            <!-- Deezer's mark is a bar-graph of stacked rules; four rising
                 columns read as that at 18px, where the real six would blur. -->
            <path d="M3 17h4M9 17h4M15 17h4" />
            <path d="M9 13h4M15 13h4" />
            <path d="M15 9h4" />
            <path d="M15 5h4" />
        {:else if name === 'strava'}
            <!-- Strava's mark is two chevrons of the same shape facing opposite
                 ways: a large one pointing up on the left, a smaller one pointing
                 down on the right, overlapping across the middle. Drawn as the
                 centre line of each band — at 18px the real outline, notch and
                 all, closes up into a blob. -->
            <path d="M5.5 14 10.5 4 15.5 14" />
            <path d="M11.8 14 15.4 21 19 14" />
        {:else if name === 'arc'}
            <!-- An arc between two places: the trip from one visit to the next,
                 which is how Arc divides a day. -->
            <path d="M5 17a7 7 0 0 1 14 0" />
            <circle cx="5" cy="19" r="1.5" />
            <circle cx="19" cy="19" r="1.5" />
        {:else if name === 'map-pin'}
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" />
            <circle cx="12" cy="9" r="2.5" />
        {:else if name === 'message'}
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        {:else if name === 'circles-overlap'}
            <!-- Two sets overlapping: the pages where the modules meet. -->
            <circle cx="9" cy="12" r="6" />
            <circle cx="15" cy="12" r="6" />
        {:else}
            <circle cx="12" cy="12" r="3" />
            <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
            <path d="M4.9 4.9l2.9 2.9M16.2 16.2l2.9 2.9" />
            <path d="M19.1 4.9l-2.9 2.9M7.8 16.2l-2.9 2.9" />
        {/if}
    </svg>
{/if}
