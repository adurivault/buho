<script lang="ts">
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import ReasonBars from '#lib/components/visualizations/guide/ReasonBars.svelte';
    import ListeningGuide from './ListeningGuide.svelte';
    import PlayLengths from './PlayLengths.svelte';
    import PresenceLanes from './PresenceLanes.svelte';
    import { PickedPlay, readPlays } from './listening.svelte.ts';

    import {
        getPlayFlags,
        getPlayLengthBins,
        getPlayReasons,
        getPresenceByMonth,
        getStoredSpotifyRow,
    } from '#lib/data/queries/listeningGuideQueries.ts';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { formatMoment } from '#lib/utils/dates.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import {
        EXAMPLE_ROW,
        busiestLane,
        entryFromStoredRow,
        presenceLanes,
        reasonShare,
        rowListing,
        summarisePlayLengths,
        yearsCovered,
    } from '#lib/visualizations/listeningGuide.ts';

    /**
     * Spotify's streaming history records how every play went: its length, why
     * it started and stopped, shuffle, device, country.
     */
    const guide = new Guide({
        module: 'listening',
        source: 'spotify',
        rows: 'plays',
        read: (range) => ({
            ...readPlays('spotify', range),
            bins: getPlayLengthBins('spotify', range),
            reasons: getPlayReasons('spotify', range),
            presence: getPresenceByMonth('spotify', range),
            flags: getPlayFlags('spotify', range),
        }),
        holds: ({ summary }) => summary.plays > 0,
    });
    const { blank, ready } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const bins = $derived(guide.figures?.bins ?? []);
    const lengths = $derived(summarisePlayLengths(bins));
    const reasons = $derived(guide.figures?.reasons ?? { start: [], end: [] });
    const afterTrack = $derived(reasonShare(reasons.start, 'trackdone'));
    const flags = $derived(guide.figures?.flags);

    const presence = $derived(guide.figures?.presence ?? []);
    const devices = $derived(presenceLanes(presence, 'device'));
    const countries = $derived(presenceLanes(presence, 'country'));
    const home = $derived(busiestLane(countries));
    const covered = $derived(yearsCovered(guide.history));

    const play = new PickedPlay(guide, 'spotify', getStoredSpotifyRow);
    const listing = $derived(
        play.row
            ? rowListing(entryFromStoredRow(play.row), formatMoment(play.row.playedAt))
            : rowListing(EXAMPLE_ROW)
    );
</script>

<ListeningGuide
    {guide}
    {play}
    source="spotify"
    titles={['One row per play', 'Where and when']}
    sample="an invented history"
    dayCaption="Each bar is as long as the play lasted; pale bars are skips. Click a play to show its row at the top."
>
    {#snippet lede()}
        Your Spotify streaming history lists every play since you opened your account: when, on
        which device, from which country, how long it lasted and why it stopped.
    {/snippet}

    {#snippet row()}
        <div class="guide-prose">
            <p>
                The extended streaming history is a zip of JSON files, a few years each, with one
                row per play{#if blank || ready}:
                    <GuideValue value={() => summary!.plays.toLocaleString()} /> here{/if}. Spotify
                sends it on request, apart from the basic account data, which only covers the last
                year. A row looks like this:
            </p>
        </div>

        <JsonListing
            lines={listing}
            label={play.row ? 'The play you picked, as the export records it' : 'An example play'}
        />

        <div class="guide-prose">
            <p>
                {play.row
                    ? 'This one is the play picked in the day further down.'
                    : 'This one is invented.'} A row is written when the play ends:
                <code>ts</code> is that moment, in UTC, and <code>ms_played</code> how long the play
                lasted, so it began at <code>ts</code> minus <code>ms_played</code>. The export
                lists every play, even one a second long, while Spotify itself counts a stream only
                after 30 seconds. Plays left of the line stopped before that{#if blank || (ready && lengths.plays > 0)}:
                    <GuideValue value={() => percent(lengths.shortShare)} /> of the plays here,
                    <GuideValue value={() => lengths.short.toLocaleString()} /> in all{/if}.
            </p>
        </div>

        <PlayLengths {bins} />

        <div class="guide-prose">
            <p>
                Why a play stopped is in the row too, in <code>reason_end</code>: the track
                finished, you skipped forward or back, playback was stopped, and a few rarer codes.
                Beside it, <code>reason_start</code> has why the play began{#if blank || (ready && afterTrack !== null)}:
                    <GuideValue value={() => percent(afterTrack!)} /> of the plays here started because
                    the track before had finished{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Share of plays by starting reason, left, and stopping reason, right."
            ready={reasons.start.length + reasons.end.length > 0}
            empty="None of your plays records a reason."
            placeholderHeight={260}
        >
            <ReasonBars {reasons} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The row ends with three yes-or-no fields, <code>shuffle</code>,
                <code>offline</code> and
                <code>
                    incognito_mode
                </code>{#if blank || (ready && flags && flags!.shuffle.known > 0)}:
                    <GuideValue value={() => percent(flags!.shuffle.on / flags!.shuffle.known)} />
                    of the plays here were on shuffle,
                    <GuideValue value={() => flags!.offline.on.toLocaleString()} /> offline and
                    <GuideValue value={() => flags!.incognito.on.toLocaleString()} /> in a private session{/if}.
                A private session hides plays from your followers, not from this file.
            </p>
        </div>
    {/snippet}

    {#snippet where()}
        <div class="guide-prose">
            <p>
                The row also names the device, in <code>platform</code>, and the country it
                connected from, in
                <code>conn_country</code>{#if blank || (ready && devices.length > 0)}:
                    <GuideValue value={() => String(devices.length)} />
                    {plural(devices.length, 'kind of device', 'kinds of device')} here{#if blank || countries.length > 0},
                        <GuideValue value={() => String(countries.length)} />
                        {plural(
                            countries.length,
                            'country',
                            'countries'
                        )}{#if blank || (home && countries.length > 1)}, mostly <GuideValue
                                value={() => home!.label}
                            />{/if}{/if}{/if}. Month by month, a new phone or a stay abroad adds a
                lane.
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
        The country matters for the clock: <code>ts</code> is in UTC, and here it is shown on this browser’s
        clock, so a song played one evening abroad can be shown in the middle of the night. With that
        in mind, a day can be laid out play by play from each play’s start
    {/snippet}

    {#snippet years()}
        Spotify Wrapped covers one year. The export covers all of them{#if blank || (ready && covered.span > 1)}:
            <GuideValue value={() => String(covered.span)} /> here{/if}.
    {/snippet}
</ListeningGuide>
