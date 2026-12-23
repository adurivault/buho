<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import { deviceWords, netflixRowListing } from '#lib/visualizations/watchingGuide.ts';
    import WatchingGuide from './WatchingGuide.svelte';
    import { PickedViewing, readViewings } from './watching.svelte.ts';

    /** One string per title, which has to say everything, and everyone on the account. */
    const guide = new Guide({
        module: 'watching',
        source: 'netflix',
        rows: 'viewings',
        read: (range) => readViewings('netflix', range),
        holds: ({ summary }) => summary.viewings > 0,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const topDevice = $derived(guide.figures?.places.devices[0] ?? null);

    const picked = new PickedViewing(guide, 'netflix');
</script>

<WatchingGuide
    {guide}
    {picked}
    source="netflix"
    title="One row per sitting"
    sample="an invented account"
    profiles="Profiles"
>
    {#snippet lede()}
        Ask Netflix for your personal information and it sends a zip of small spreadsheets: ratings,
        searches, devices, and one with a row for every time something played, on every profile of
        the account. It has the minute it started and how long it ran, which is enough to find every
        evening again, down to the episode.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                The file is <code>ViewingActivity.csv</code>, in the folder
                <code>CONTENT_INTERACTION</code>. A row is one sitting in front of one title, not
                one title: an episode left halfway and finished the next day is two{#if blank || (ready && summary!.resumed > 0)}.
                    Here, <GuideValue value={() => summary!.resumed.toLocaleString()} />
                    {plural(summary?.resumed, 'row')} came back to a title already started{/if}. A
                row looks like this:
            </p>
        </div>

        <JsonListing
            lines={netflixRowListing(picked.row)}
            syntax="sqlite"
            label={picked.row ? 'The viewing you picked, as the file has it' : 'An example viewing'}
        />

        <div class="guide-prose">
            <p>
                {picked.row
                    ? 'This one is the viewing picked in the day further down.'
                    : 'This one is invented.'} The title is all there is about what you watched. Series,
                season and episode are written in one go, in the language of the account, and a film is
                just its name{#if blank || ready}:
                    <GuideValue value={() => summary!.episodes.toLocaleString()} />
                    {plural(summary?.episodes, 'episode')} of
                    <GuideValue value={() => summary!.series.toLocaleString()} />
                    series here, and
                    <GuideValue value={() => summary!.films.toLocaleString()} />
                    {plural(summary?.films, 'film')}{/if}. There is no genre, no cast, and nothing
                on how long the whole title is, so a short row can be a short episode or one you
                gave up on.
            </p>
            <p>
                <code>Attributes</code> says when a title started by itself{#if blank || (ready && summary!.autoplayed > 0)},
                    as
                    <GuideValue value={() => percent(summary!.autoplayed / summary!.viewings)} /> of these
                    did{/if}. Trailers and clips have rows of their own, marked in
                <code>Supplemental Video Type</code>, and are left out of everything on this page.
                The rest of a row is about where: the country, and the device{#if blank || (ready && topDevice)},
                    a <GuideValue value={() => deviceWords(topDevice!.name)} />
                    most of the time here{/if}.
            </p>
            <p>
                Everyone on the account is in the same file, told apart by <code>
                    Profile Name
                </code>{#if blank || (ready && summary!.profiles > 1)}:
                    <GuideValue value={() => summary!.profiles.toLocaleString()} /> profiles count here{/if}.
                Nothing says which one is yours, so they all count until you choose, under
                <em>Add more</em> at the top of the page.
            </p>
        </div>
    {/snippet}

    {#snippet clock()}
        <code>Start Time</code> is in UTC, whatever the country of the row, and shown here in this
        browser’s time zone. With <code>Duration</code>, it lays an evening out from one episode to
        the next
    {/snippet}
</WatchingGuide>
