<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import ListeningGuide from './ListeningGuide.svelte';
    import PlayLengths from './PlayLengths.svelte';
    import PresenceLanes from './PresenceLanes.svelte';
    import { PickedPlay, readPlays } from './listening.svelte.ts';

    import {
        getPlayLengthBins,
        getPresenceByMonth,
        getStoredPlay,
    } from '#lib/data/queries/listeningGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import {
        busiestLane,
        deezerRowListing,
        presenceLanes,
        summarisePlayLengths,
        yearsCovered,
    } from '#lib/visualizations/listeningGuide.ts';

    /** Deezer's spreadsheet records that a play happened, and for how long. */
    const guide = new Guide({
        module: 'listening',
        source: 'deezer',
        rows: 'plays',
        read: (range) => ({
            ...readPlays('deezer', range),
            bins: getPlayLengthBins('deezer', range),
            presence: getPresenceByMonth('deezer', range),
        }),
        holds: ({ summary }) => summary.plays > 0,
        // The sample is an invented Spotify history.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const bins = $derived(guide.figures?.bins ?? []);
    const lengths = $derived(summarisePlayLengths(bins));
    const devices = $derived(presenceLanes(guide.figures?.presence ?? [], 'device'));
    const device = $derived(busiestLane(devices));
    /** Deezer's history has holes: years with no play at all. */
    const covered = $derived(yearsCovered(guide.history));

    const play = new PickedPlay(guide, 'deezer', (at) => getStoredPlay('deezer', at));
    const listing = $derived(deezerRowListing(play.row));
</script>

<ListeningGuide
    {guide}
    {play}
    source="deezer"
    titles={['One row per play', 'Where and when']}
    dayCaption="Each bar is as long as the play lasted. Click a play to show its row at the top."
>
    {#snippet lede()}
        Deezer’s personal data export is a spreadsheet: a sheet for each kind of data about you, and
        on one of them a row for every play, with the song, how long you listened, the device and
        the IP address.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                The export is one <code>.xlsx</code> workbook. Favourites, playlists and settings
                each have a sheet; the plays are on <code>10_listeningHistory</code>, one row each{#if blank || ready}:
                    <GuideValue value={() => summary!.plays.toLocaleString()} /> here{/if}. A row
                looks like this:
            </p>
        </div>

        <JsonListing
            lines={listing}
            syntax="sqlite"
            label={play.row ? 'The play you picked, as the sheet records it' : 'An example play'}
        />

        <div class="guide-prose">
            <p>
                {play.row
                    ? 'This one is the play picked in the day further down.'
                    : 'This one is invented.'} The ISRC is the code of the recording, the same on every
                service and different for each recording of a song: a live version has its own{#if blank || (ready && summary!.isrcs > 0)},
                    and there are
                    <GuideValue value={() => summary!.isrcs.toLocaleString()} /> different recordings
                    here{/if}.
            </p>
            <p>
                Deezer records no skips, but a skip is a short <code>
                    Listening Time
                </code>{#if blank || (ready && lengths.plays > 0)}:
                    <GuideValue value={() => percent(lengths.shortShare)} /> of the plays here last under
                    30 seconds{/if}.
                {#if blank || (ready && summary!.unknownLength > 0)}
                    For
                    <GuideValue value={() => summary!.unknownLength.toLocaleString()} />
                    {plural(summary?.unknownLength, 'play', 'plays')}, Deezer wrote −1: it did not
                    record the length.
                {/if}
            </p>
        </div>

        <PlayLengths {bins} />
    {/snippet}

    {#snippet where()}
        <div class="guide-prose">
            <p>
                Each row names the app and the device, in <code>Platform Name</code> and
                <code>Platform Model</code>{#if blank || (ready && devices.length > 0)}:
                    <GuideValue value={() => String(devices.length)} />
                    {plural(devices.length, 'kind of device', 'kinds of device')}
                    here{#if blank || (device && devices.length > 1)}, mostly <GuideValue
                            value={() => device!.label}
                        />{/if}{/if}. Month by month, a new phone adds a lane. There is no country,
                only the IP address.
            </p>
        </div>

        <PresenceLanes
            groups={[{ title: 'Device', lanes: devices }]}
            caption="One lane per kind of device."
            empty="Your export names no device."
            share={{ name: 'devices', title: 'Devices, by month' }}
        />
    {/snippet}

    {#snippet clock()}
        The <code>Date</code> column has no time zone either, so its times are read as written. They are
        enough to lay out a day play by play
    {/snippet}

    {#snippet years()}
        Deezer’s history is partial, and whole years can be missing{#if blank || (ready && covered.span > 1)}:
            {#if blank || covered.silent > 0}<GuideValue
                    value={() => covered.silent.toLocaleString()}
                />
                of the <GuideValue value={() => String(covered.span)} /> years here have no play{:else}here,
                each of the <GuideValue value={String(covered.span)} /> years has some{/if}{/if}.
    {/snippet}
</ListeningGuide>
