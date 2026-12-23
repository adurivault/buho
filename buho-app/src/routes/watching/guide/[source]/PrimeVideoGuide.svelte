<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import { deviceWords, primeRowListing } from '#lib/visualizations/watchingGuide.ts';
    import WatchingGuide from './WatchingGuide.svelte';
    import { PickedViewing, readViewings } from './watching.svelte.ts';

    /** Sixty columns, most of them on the connection, and a title written back to front. */
    const guide = new Guide({
        module: 'watching',
        source: 'prime-video',
        rows: 'viewings',
        read: (range) => readViewings('prime-video', range),
        holds: ({ summary }) => summary.viewings > 0,
        // The sample is an invented Netflix account.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const topDevice = $derived(guide.figures?.places.devices[0] ?? null);

    const picked = new PickedViewing(guide, 'prime-video');
</script>

<WatchingGuide
    {guide}
    {picked}
    source="prime-video"
    title="One row per sitting"
    profiles="Kinds of profile"
>
    {#snippet lede()}
        Amazon can send you what it has on your Prime Video account, one file among the many of an
        Amazon data request. It has a row for every time something played: the title, the second it
        started, how long you watched, on what. Even the trailers have a row.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                The file is <code>Viewing History.csv</code>, in a folder called
                <code>Your Prime Video Viewing Activity</code>. A row is one sitting in front of one
                title, so an episode finished the next day is two{#if blank || (ready && summary!.resumed > 0)}.
                    Here, <GuideValue value={() => summary!.resumed.toLocaleString()} />
                    {plural(summary?.resumed, 'row')} came back to a title already started{/if}. It
                has some sixty columns, and most of them are about the video stream: the bandwidth,
                the seconds spent buffering, how much of it was in 4K. The ones about you:
            </p>
        </div>

        <JsonListing
            lines={primeRowListing(picked.row)}
            syntax="sqlite"
            label={picked.row ? 'The viewing you picked, as the file has it' : 'An example viewing'}
        />

        <div class="guide-prose">
            <p>
                {picked.row
                    ? 'This one is the viewing picked in the day further down.'
                    : 'This one is invented.'} The title starts with the episode, then a hyphen, then
                the series and its season; a film is just its name{#if blank || ready}:
                    <GuideValue value={() => summary!.episodes.toLocaleString()} />
                    {plural(summary?.episodes, 'episode')} of
                    <GuideValue value={() => summary!.series.toLocaleString()} />
                    series here, and
                    <GuideValue value={() => summary!.films.toLocaleString()} />
                    {plural(summary?.films, 'film')}{/if}. No column says which of the two a row is.
                When an episode comes without its season, the other titles of the same series give
                it away; an episode with no such company is taken for a film.
            </p>
            <p>
                Trailers have rows of their own, marked <code>Promo</code> in
                <code>Material Type Description</code>, and are left out of everything on this page.
                For the rest, <code>Is Autoplay</code> says whether it started by itself{#if blank || (ready && summary!.autoplayed > 0)},
                    as
                    <GuideValue value={() => percent(summary!.autoplayed / summary!.viewings)} />
                    of these did{/if}.
            </p>
            <p>
                Each row also has the device{#if blank || (ready && topDevice)}, a <GuideValue
                        value={() => deviceWords(topDevice!.name)}
                    />
                    most of the time here,{/if} and the country, with columns for the city, the postcode
                and the internet provider beside it. For who was watching there is only
                <code>Profile Type</code>, an adult’s profile or a child’s, and never a name. Both
                count until you choose, under <em>Add more</em> at the top of the page.
            </p>
        </div>
    {/snippet}

    {#snippet clock()}
        <code>Playback Start Datetime (UTC)</code> has its time zone in its name, and is shown here
        in this browser’s. With <code>Seconds Viewed</code>, it lays an evening out from one episode
        to the next
    {/snippet}
</WatchingGuide>
