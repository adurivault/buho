<script lang="ts">
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import {
        getPlayFlags,
        getPlayLengthBins,
        getPlayReasons,
        getPresenceByMonth,
        getStoredPlay,
    } from '#lib/data/queries/listeningGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import {
        appleReasonRows,
        appleRowListing,
        busiestLane,
        presenceLanes,
        summarisePlayLengths,
        yearsCovered,
    } from '#lib/visualizations/listeningGuide.ts';
    import ListeningGuide from './ListeningGuide.svelte';
    import PlayLengths from './PlayLengths.svelte';
    import PresenceLanes from './PresenceLanes.svelte';
    import { PickedPlay, readPlays } from './listening.svelte.ts';

    /** Apple's file has everything about a play but who sings it. */
    const guide = new Guide({
        module: 'listening',
        source: 'apple-music',
        rows: 'plays',
        read: (range) => ({
            ...readPlays('apple-music', range),
            bins: getPlayLengthBins('apple-music', range),
            reasons: getPlayReasons('apple-music', range),
            presence: getPresenceByMonth('apple-music', range),
            flags: getPlayFlags('apple-music', range),
        }),
        holds: ({ summary }) => summary.plays > 0,
        // The sample is an invented Spotify history.
        sampled: false,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const flags = $derived(guide.figures?.flags);
    const bins = $derived(guide.figures?.bins ?? []);
    const lengths = $derived(summarisePlayLengths(bins));
    const reasons = $derived(appleReasonRows(guide.figures?.reasons.end ?? []));
    const devices = $derived(presenceLanes(guide.figures?.presence ?? [], 'device'));
    const countries = $derived(presenceLanes(guide.figures?.presence ?? [], 'country'));
    const device = $derived(busiestLane(devices));
    const covered = $derived(yearsCovered(guide.history));

    const play = new PickedPlay(guide, 'apple-music', (at) => getStoredPlay('apple-music', at));
    const listing = $derived(appleRowListing(play.row));
</script>

<ListeningGuide
    {guide}
    {play}
    source="apple-music"
    titles={['One row per play', 'Where and when']}
    dayCaption="Each bar is as long as the play lasted; pale bars are skips. Click a play to show its row at the top."
>
    {#snippet lede()}
        Apple’s data export has a file of everything you played on Apple Music: the song, when it
        started and stopped, why it stopped, on which device and in which country. The one thing
        missing is the artist.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                The part of the export called Apple Media Services is a zip of spreadsheets about
                purchases, apps and subscriptions. The music is in a second zip inside it, and the
                plays in one file there{#if blank || ready}:
                    <GuideValue value={() => summary!.plays.toLocaleString()} /> here{/if}. It has
                some sixty columns. The ones that say something about a play:
            </p>
        </div>

        <JsonListing
            lines={listing}
            syntax="sqlite"
            label={play.row ? 'The play you picked, as the file records it' : 'An example play'}
        />

        <div class="guide-prose">
            <p>
                {play.row
                    ? 'This one is the play picked in the day further down.'
                    : 'This one is invented.'} There is a title and an album, and no artist. The names
                shown here come from the other files of the zip, your library and a summary of each day,
                which list songs with their artist{#if blank || ready}:
                    <GuideValue value={() => summary!.artists.toLocaleString()} />
                    {plural(summary?.artists, 'artist')} found{/if}. A song that is in neither stays
                without one.
            </p>
            <p>
                A pause ends a row as well, so a song paused twice is three rows in the file. They
                are counted as one play here when the music went on within 30 seconds{#if blank || (ready && lengths.plays > 0)}.
                    Even so, <GuideValue value={() => percent(lengths.shortShare)} /> of the plays last
                    under 30 seconds{/if}.
            </p>
        </div>

        <PlayLengths {bins} />

        <div class="guide-prose">
            <p>
                Why a play stopped is in <code>End Reason Type</code>, in words this time: the song
                reached its end, you skipped it, you chose another one, you closed the app{#if blank || (ready && flags && flags.shuffle.known > 0)}.
                    Two more columns say whether you were on shuffle,
                    <GuideValue value={() => percent(flags!.shuffle.on / flags!.shuffle.known)} />
                    of the plays here, and offline,
                    <GuideValue value={() => flags!.offline.on.toLocaleString()} />
                    {plural(flags?.offline.on, 'play')}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Share of plays by the reason they stopped, and Apple’s word for it."
            ready={reasons.length > 0}
            empty="None of your plays records a reason."
            placeholderHeight={260}
        >
            <RankedBars rows={reasons} label="Why the plays stopped" />
        </GuideFigure>
    {/snippet}

    {#snippet where()}
        <div class="guide-prose">
            <p>
                <code>Build Version</code> names the app, the system and the exact model of the
                device{#if blank || (ready && devices.length > 0)}:
                    <GuideValue value={() => String(devices.length)} />
                    {plural(devices.length, 'kind of device', 'kinds of device')}
                    here{#if blank || (device && devices.length > 1)}, mostly <GuideValue
                            value={() => device!.label}
                        />{/if}{/if}.
                <code>ISO Country</code> has a country, and the IP address is there too. Month by month,
                a new phone or a new country adds a lane.
            </p>
        </div>

        <PresenceLanes
            groups={[
                { title: 'Device', lanes: devices },
                { title: 'Country', lanes: countries },
            ]}
            caption="One lane per device and per country."
            empty="Your export names no device and no country."
            share={{ name: 'devices-countries', title: 'Devices and countries, by month' }}
        />
    {/snippet}

    {#snippet clock()}
        The two times of a play are in UTC, and <code>UTC Offset In Seconds</code> says how far from it
        your own clock was. That is more than most services write down: a song played one evening abroad
        stays in the evening. On the line of one day, each play goes from its start to its end
    {/snippet}

    {#snippet years()}
        Apple Music opened in the summer of 2015, and no history is older than that{#if blank || (ready && covered.span > 1)}.
            There are <GuideValue value={() => String(covered.span)} /> years here{/if}.
    {/snippet}
</ListeningGuide>
