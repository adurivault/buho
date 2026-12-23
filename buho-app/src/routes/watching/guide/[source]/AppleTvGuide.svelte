<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { plural } from '#lib/utils/format.ts';
    import { appleTvRowListing, deviceWords } from '#lib/visualizations/watchingGuide.ts';
    import WatchingGuide from './WatchingGuide.svelte';
    import { PickedViewing, readViewings } from './watching.svelte.ts';

    /** Columns that say one thing and hold another, and a row for every pause. */
    const guide = new Guide({
        module: 'watching',
        source: 'apple-tv',
        rows: 'viewings',
        read: (range) => readViewings('apple-tv', range),
        holds: ({ summary }) => summary.viewings > 0,
        // The sample is an invented Netflix account.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const topDevice = $derived(guide.figures?.places.devices[0] ?? null);

    const picked = new PickedViewing(guide, 'apple-tv');
</script>

<WatchingGuide {guide} {picked} source="apple-tv" title="One row per stop">
    {#snippet lede()}
        The export that has your Apple Music plays also has what you watched in the TV app: Apple’s
        own series, and the films you bought or rented there. It is a log of the player, with a row
        each time a video stops, which makes for a lot of rows in one evening.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                The part of the export called Apple Media Services is a zip of spreadsheets. The one
                for videos is <code>Video Play Activity.csv</code>, a few folders down, in
                <code>Stores Activity</code>. It has some 120 columns, most of them on the player.
                These are the ones that say what you watched:
            </p>
        </div>

        <JsonListing
            lines={appleTvRowListing(picked.row)}
            syntax="sqlite"
            label={picked.row ? 'The viewing you picked, in the file’s columns' : 'An example row'}
        />

        <div class="guide-prose">
            <p>
                {picked.row
                    ? 'This one is the viewing picked in the day further down.'
                    : 'This one is invented.'} The names of the columns are misleading:
                <code>Content Episode Name</code>
                is the series, and the episode is in <code>Content Title</code>. A film has no
                season and no number{#if blank || ready}:
                    <GuideValue value={() => summary!.episodes.toLocaleString()} />
                    {plural(summary?.episodes, 'episode')} of
                    <GuideValue value={() => summary!.series.toLocaleString()} />
                    series here, and
                    <GuideValue value={() => summary!.films.toLocaleString()} />
                    {plural(summary?.films, 'film')}{/if}.
            </p>
            <p>
                A pause ends a row and starts another, a jump ahead does too, and the same stop can
                be written several times. They are counted as one viewing here when the video went
                on within 15 minutes. After longer than that it is another one{#if blank || (ready && summary!.resumed > 0)},
                    as it is for
                    <GuideValue value={() => summary!.resumed.toLocaleString()} />
                    {plural(summary?.resumed, 'viewing')} here{/if}.
            </p>
            <p>
                The device goes by its model number{#if blank || (ready && topDevice)}, and is a
                    <GuideValue value={() => deviceWords(topDevice!.name)} />
                    most of the time here{/if}. There are columns for your year of birth and your
                postcode, but none for the country you were in, and no profile. What you watch in
                another company’s app, when that app tells Apple about it, is in another file,
                <code>TV App Favorites and Activity.json</code>. It has where you left each title,
                and nothing on how long you watched, so it is not on this page.
            </p>
        </div>
    {/snippet}

    {#snippet clock()}
        <code>UTC Start Time</code> has its time zone in its name, and is shown here in this
        browser’s. With <code>Feature Play Duration</code>, in milliseconds, it lays an evening out
        from one episode to the next
    {/snippet}
</WatchingGuide>
