<script lang="ts">
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import ListeningGuide from './ListeningGuide.svelte';
    import { PickedPlay, readPlays } from './listening.svelte.ts';

    import { getStoredPlay, getTopTracks } from '#lib/data/queries/listeningGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import {
        scrobbleListing,
        trackRows,
        yearsCovered,
    } from '#lib/visualizations/listeningGuide.ts';

    /** Last.fm's scrobbles record only that a track was played, and when. */
    const guide = new Guide({
        module: 'listening',
        source: 'lastfm',
        rows: 'plays',
        read: (range) => ({
            ...readPlays('lastfm', range),
            tops: getTopTracks('lastfm', 8, range),
        }),
        holds: ({ summary }) => summary.plays > 0,
        // The sample is an invented Spotify history.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const tops = $derived(guide.figures?.tops ?? []);
    const covered = $derived(yearsCovered(guide.history));

    const play = new PickedPlay(guide, 'lastfm', (at) => getStoredPlay('lastfm', at));
    const listing = $derived(scrobbleListing(play.row));
</script>

<ListeningGuide
    {guide}
    {play}
    source="lastfm"
    word="scrobble"
    timed={false}
    titles={['One scrobble per track', 'Days and hours']}
    dayCaption="One tick per scrobble, which has no length. Click one to show it at the top."
>
    {#snippet lede()}
        Last.fm keeps a scrobble for every track your players report to it, whatever played it: the
        artist, the album, the title and the time.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                Last.fm has no export of its own. The file comes from a community tool that pages
                through Last.fm’s public API, 200 scrobbles at a time, and saves them as JSON{#if blank || ready}:
                    <GuideValue value={() => summary!.plays.toLocaleString()} /> scrobbles here{/if}.
                A scrobble looks like this:
            </p>
        </div>

        <JsonListing
            lines={listing}
            label={play.row
                ? 'The scrobble you picked, as the file records it'
                : 'An example scrobble'}
        />

        <div class="guide-prose">
            <p>
                {play.row
                    ? 'This one is the scrobble picked in the day further down.'
                    : 'This one is invented.'} Nothing in it says which player sent it, or how long the
                track played. A player sends a scrobble once a track has played for half its length or
                four minutes, whichever comes first, as long as the track lasts over 30 seconds. So nothing
                here is a skip, and this guide counts scrobbles, not minutes{#if blank || (ready && tops.length > 0)}.
                    The track scrobbled most is
                    <GuideValue value={() => tops[0].track} />{#if blank || tops[0].artist}, by <GuideValue
                            value={() => tops[0].artist!}
                        />{/if},
                    <GuideValue value={() => tops[0].plays.toLocaleString()} /> times{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The tracks scrobbled most."
            ready={tops.length > 0}
            placeholderHeight={300}
        >
            <RankedBars rows={trackRows(tops)} label="Tracks by scrobbles" verbatim />
        </GuideFigure>
    {/snippet}

    {#snippet clock()}
        Each scrobble has the moment its track started, in <code>date.uts</code>: seconds since 1
        January 1970, in UTC, shown here on this browser’s clock. Without a length, a scrobble is a
        single tick on the line of a day
    {/snippet}

    {#snippet years()}
        Last.fm keeps every scrobble since your first player was connected{#if blank || (ready && covered.span > 1)}:
            <GuideValue value={() => String(covered.span)} /> years here{/if}.
    {/snippet}
</ListeningGuide>
