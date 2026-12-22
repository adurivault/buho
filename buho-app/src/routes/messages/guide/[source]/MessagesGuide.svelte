<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuidePeriodPicker from '#lib/components/guide/GuidePeriodPicker.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideSourcePicker, {
        type SourceOption,
    } from '#lib/components/guide/GuideSourcePicker.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import ConstellationChart from '#lib/components/visualizations/ConstellationChart.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';

    import {
        getChatDays,
        getChatPoints,
        getChatRanking,
        getChatWeekHours,
        getChatsSummary,
        getDayMessages,
        getGapBins,
        getReactionRanking,
        getReplyTimes,
        type ChatCount,
        type ChatDay,
        type ChatPoint,
        type ChatWeekHour,
        type ChatsSummary,
        type DayMessage,
        type GapBin,
        type GuideNetwork,
        type ReactionCount,
        type ReplyTimes,
    } from '#lib/data/queries/messagesGuideQueries.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import {
        WEEKDAY_NAMES,
        hourLabel,
        peakCell,
        weekHourChart,
    } from '#lib/visualizations/d3/weekHour.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import {
        GUIDE_SOURCES,
        SESSION_BIN,
        busiestDay,
        chatListing,
        chatRows,
        dailyMessages,
        excerpt,
        extraParts,
        focusDay,
        formatGap,
        gapRows,
        guideSource,
        messageMarks,
        metaListing,
        reactionRows,
        shareUnder,
    } from '#lib/visualizations/messagesGuide.ts';

    /**
     * What one service's export of your messages records, told by what a
     * reader learns from it, in three parts: the file and what it leaves out;
     * the chats, where a conversation ends and how long a reply takes; then
     * one day, a week, and how far back it all goes. WhatsApp writes a text
     * file per chat; Messenger and Instagram, both Meta's, the same JSON, which
     * also has the photos, the unsent messages and the reactions.
     *
     * Every sentence holds for any export and is rendered on the server for
     * whoever arrives from a search. The reader's own figures go inside those
     * sentences once an export is loaded, in `.guide-value`, never in a
     * sentence of their own. It describes the data and draws no conclusion
     * about the person.
     *
     * The figures read the guide's own service only: a Messenger message never
     * went through WhatsApp's text file.
     */
    interface Props {
        source: GuideNetwork;
    }

    let { source }: Props = $props();

    const about = $derived(guideSource(source));
    /** Messenger and Instagram: Meta's JSON, the reactions in it. */
    const meta = $derived(source !== 'whatsapp');

    const STEPS = $derived(
        [
            {
                id: 'messages-file',
                title: meta ? 'One folder per chat' : 'One line per message',
            },
            { id: 'messages-chats', title: 'Chats and conversations' },
            { id: 'messages-days', title: 'From one day to years' },
        ].map((step, index) => ({ ...step, number: index + 1 }))
    );

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const articleLd = $derived({
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: about.title,
        description: about.description,
        url: `${SITE_URL}/messages/guide/${source}`,
        about: { '@type': 'Thing', name: about.about },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    });

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.messages && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('messages'));

    let sampling = $state(false);

    /** The sample is built on request and behind a dynamic import, as on the welcome. */
    async function loadSample() {
        sampling = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo('messages');
        } finally {
            sampling = false;
        }
    }

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<ChatsSummary | null>(null);
    let chats = $state<ChatCount[]>([]);
    /** Every day of the export; `days` are the ones in the window. */
    let history = $state.raw<ChatDay[]>([]);
    const amounts = $derived(history.map((day) => ({ date: day.date, value: day.messages })));
    const days = $derived(period.within(history));
    let points = $state.raw<ChatPoint[]>([]);
    let gaps = $state<GapBin[]>([]);
    let replies = $state<ReplyTimes | null>(null);
    let mine = $state.raw<ChatWeekHour[]>([]);
    let theirs = $state.raw<ChatWeekHour[]>([]);
    let reactions = $state<ReactionCount[]>([]);

    // One pass over a table the import has already finished building. Dropped
    // when the messages go and read again when they are back, since a new chat
    // changes every figure.
    let readFor: string | null = null;
    $effect(() => {
        const { key, range } = period;
        if (!hasData) {
            readFor = null;
            loaded = false;
            period.clear();
            return;
        }
        if (readFor === key) return;
        readFor = key;
        (async () => {
            const read = await Promise.all([
                getChatsSummary(source, range),
                getChatRanking(source, undefined, range),
                getChatDays(source),
                getChatPoints(source, range),
                getGapBins(source, range),
                getReplyTimes(source, range),
                getChatWeekHours(source, 'sent', range),
                getChatWeekHours(source, 'received', range),
                getReactionRanking(source, undefined, range),
            ]);
            // Another window was picked meanwhile: its own figures are on the way.
            if (readFor !== key) return;
            [summary, chats, history, points, gaps, replies, mine, theirs, reactions] = read;
            loaded = true;
        })();
    });

    /** Messages are loaded, and some of them came from this guide's service. */
    const ready = $derived(hasData && loaded && (summary?.messages ?? 0) > 0);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!hasData || !loaded);
    /** Messages are loaded, but none from this guide's service. */
    const otherServices = $derived(hasData && loaded && history.length === 0);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : otherServices
              ? `Drawn once ${about.label} messages are loaded: the ones here come from another service.`
              : loaded && !ready
                ? 'Nothing in the period picked above.'
                : 'Reading your export…'
    );
    const sampleOffer = $derived(hasData ? undefined : loadSample);

    const noun = (count: number, one: string, many: string) => (count === 1 ? one : many);

    /** One guide per service, each with the messages of it that are loaded. */
    const pickerOptions = $derived<SourceOption[]>(
        GUIDE_SOURCES.map((option) => ({
            id: option.id,
            label: option.label,
            href: resolve('/messages/guide/[source]', { source: option.id }),
            count: hasData
                ? (dataStore.messagesSummary.find((entry) => entry.network === option.id)
                      ?.messages ?? 0)
                : 0,
        }))
    );
    /** The other services whose messages are loaded. */
    const elsewhere = $derived(
        pickerOptions.filter((option) => option.id !== source && (option.count ?? 0) > 0)
    );

    /* --- what the prose quotes -------------------------------------------------- */

    const count = (kind: string) => summary?.kinds[kind] ?? 0;
    const extras = $derived(extraParts(blank ? null : summary));
    const busiest = $derived(busiestDay(days));
    const emptyDays = $derived(summary ? Math.max(0, summary.spanDays - summary.days) : 0);
    const asCells = (rows: ChatWeekHour[]) =>
        rows.map((row) => ({ dow: row.dow, hour: row.hour, value: row.messages }));
    const myPeak = $derived(peakCell(asCells(mine)));
    const theirPeak = $derived(peakCell(asCells(theirs)));

    /** Names in a sentence: "Alex", "Alex and Alexandre", "A, B and C". */
    function listNames(names: string[]): string {
        if (names.length <= 1) return names[0] ?? '';
        return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    }

    /* --- one day ------------------------------------------------------------- */

    const dayList = $derived(days.map((day) => day.date));
    let picked = $state<string | null>(null);
    /** The day on screen: the one picked, or a full but ordinary one. */
    const day = $derived(picked && dayList.includes(picked) ? picked : focusDay(days));

    function openDay(date: string) {
        picked = date;
        document.getElementById('messages-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayMessages = $state.raw<DayMessage[]>([]);
    let messagesFor: string | null = null;
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            messagesFor = null;
            dayMessages = [];
            return;
        }
        if (current === messagesFor) return;
        messagesFor = current;
        getDayMessages(source, current).then((rows) => {
            if (messagesFor === current) dayMessages = rows;
        });
    });

    const marks = $derived(messageMarks(dayMessages));

    /* --- every week ------------------------------------------------------------- */

    const SIDES = [
        { key: 'all', label: 'All' },
        { key: 'mine', label: 'Yours' },
        { key: 'theirs', label: 'Theirs' },
    ];
    let side = $state('all');
    const weekCells = $derived.by(() => {
        if (side === 'mine') return asCells(mine);
        if (side === 'theirs') return asCells(theirs);
        const both = new Map<string, { dow: number; hour: number; value: number }>();
        for (const cell of [...asCells(mine), ...asCells(theirs)]) {
            const key = `${cell.dow}:${cell.hour}`;
            const existing = both.get(key);
            if (existing) existing.value += cell.value;
            else both.set(key, { ...cell });
        }
        return [...both.values()];
    });

    /* --- every message --------------------------------------------------------- */

    const matchedColor = $derived.by(() => {
        void themeStore.theme;
        return peakColor('messages');
    });

    let plotWidth = $state(0);
    const plotHeight = $derived(Math.round(Math.min(640, Math.max(420, plotWidth * 0.6))));

    function messageTooltip(meta: Record<string, unknown>) {
        const sentAt = typeof meta.sentAt === 'string' ? meta.sentAt : '';
        const text = typeof meta.text === 'string' ? excerpt(meta.text) : '';
        return {
            title: (meta.chat as string) ?? '',
            lines: [
                `${(meta.sender as string) ?? ''} · ${formatDay(sentAt.slice(0, 10))}, ${sentAt.slice(11, 16)}`,
                ...(text ? [text] : []),
            ],
            hint: 'Click to open this day',
        };
    }

    /* --- conversations and replies ----------------------------------------------- */

    const gapList = $derived(gapRows(gaps));
    const replyColumns = $derived(
        replies
            ? [
                  { id: 'mine', title: 'Your replies', rows: gapRows(replies.mine, SESSION_BIN) },
                  {
                      id: 'theirs',
                      title: 'Their replies',
                      rows: gapRows(replies.theirs, SESSION_BIN),
                  },
              ]
            : []
    );
    const hasReplies = $derived(
        replies !== null && replies.mine.length + replies.theirs.length > 0
    );

    /* --- wording --------------------------------------------------------------------- */

    function formatDay(date: string): string {
        const parsed = new Date(`${date}T00:00:00Z`);
        if (Number.isNaN(parsed.getTime())) return date;
        return parsed.toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        });
    }

    let weekWidth = $state(0);
    let stripsWidth = $state(0);
</script>

<Seo title={about.seoTitle} description={about.description} jsonLd={articleLd} />

{#snippet sourcePicker()}
    <GuideSourcePicker options={pickerOptions} current={source} label="Guides by service" />
{/snippet}

{#snippet sideToggle()}
    <MeasureToggle label="Messages" options={SIDES} value={side} onChange={(key) => (side = key)} />
{/snippet}

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Messages guide" {source} picker={sourcePicker} title={about.title}>
        {#snippet lede()}
            <p>
                {#if source === 'messenger'}
                    Facebook’s “Download your information”, asked for in JSON, has a folder for each
                    of your Messenger chats: every message, with its sender, its time and its
                    reactions.
                {:else if source === 'instagram'}
                    Instagram’s “Download your information”, asked for in JSON, has a folder for
                    each of your chats in direct messages: every message, with its sender, its time
                    and its reactions.
                {:else}
                    A WhatsApp chat export is just a text file. Every message is in it, with its
                    date, time and sender: enough to see when you write, to whom, and how fast the
                    replies come.
                {/if}
                {#if otherServices}
                    None of the messages loaded comes from {about.label}, so the figures here stay
                    empty{#if elsewhere.length > 0}: yours are in the guide for {#each elsewhere as other, index (other.id)}{index ===
                            0
                                ? ''
                                : ' and '}<a href={other.href}>{other.label}</a>{/each}{:else}: the
                        Explorer draws them all{/if}.
                {/if}
                Let's explore what's in it.
            </p>
        {/snippet}
        {#if !otherServices}
            <GuidePeriodPicker
                {period}
                days={amounts}
                unit={{ one: 'message', many: 'messages' }}
                sample={sample ? 'invented chats' : undefined}
                trackId="messages-guide"
            >
                {#snippet detail()}
                    in <GuideValue value={blank ? null : (summary?.chats ?? 0).toLocaleString()} />
                    {noun(blank ? 2 : (summary?.chats ?? 0), 'chat', 'chats')}, <GuideValue
                        value={blank ? null : (summary?.words ?? 0).toLocaleString()}
                    />
                    {noun(blank ? 2 : (summary?.words ?? 0), 'word', 'words')}
                {/snippet}
            </GuidePeriodPicker>
        {/if}
    </GuideHero>

    <GuideStep {...step('messages-file')}>
        {#if meta}
            <div class="guide-prose">
                <p>
                    Each chat is a folder in <code>messages/inbox</code>, its messages in a file
                    named
                    <code>message_1.json</code>, then <code>message_2.json</code> and on when there are
                    many. Message requests and archived chats have folders of their own, beside the inbox.
                    A message looks like this:
                </p>
            </div>

            <JsonListing lines={metaListing} label="A message of a chat file" />

            <div class="guide-prose">
                <p>
                    Accents and emoji come out garbled, é as Ã©, an old bug of Meta’s export: the
                    bytes are right but labelled with the wrong encoding, so the text can be put
                    back as it was. Each chat also lists its participants, you among them, without
                    saying which one is you. In this guide, the name found in the most chats is
                    taken as yours{#if blank || (ready && summary && summary!.selves.length > 0)}:
                        <GuideValue value={blank ? null : listNames(summary!.selves)} />{/if}.
                </p>
                <p>
                    A message can also be a photo, a video, a voice message or a link, the file
                    itself in the chat’s folder{#if blank || (ready && extras.length > 0)}: here, {#each extras as part, index (part.key)}{index ===
                            0
                                ? ''
                                : index === extras.length - 1
                                  ? ' and '
                                  : ', '}<GuideValue value={part.value} />
                            {part.noun}{/each}{/if}. A message its sender unsent stays in the file,
                    marked
                    <code>
                        is_unsent
                    </code>{#if blank || (ready && summary && summary!.unsent > 0)}&nbsp;(<GuideValue
                            value={blank ? null : summary!.unsent.toLocaleString()}
                        /> here){/if}. And every reaction is there, with who gave it{#if blank || (ready && summary && summary!.reactions > 0)}:
                        <GuideValue value={blank ? null : summary!.reactions.toLocaleString()} /> here,
                        on <GuideValue
                            value={blank ? null : percent(summary!.reacted / summary!.messages)}
                        /> of the messages{/if}.
                </p>
            </div>

            <GuideFigure
                caption="The reactions used most, and the share of them on your messages."
                ready={ready && reactions.length > 0}
                placeholder={ready ? 'No reaction in this export.' : placeholder}
                placeholderHeight={240}
                onSample={sampleOffer}
                {sampling}
            >
                <RankedBars rows={reactionRows(reactions)} label="Reactions by use" verbatim />
            </GuideFigure>
        {:else}
            <div class="guide-prose">
                <p>
                    Each chat is exported on its own, as a text file with one line per message: the
                    date and the time, the sender’s name as your phone shows it, then the text.
                </p>
            </div>

            <JsonListing lines={chatListing} label="A few minutes of a chat" />

            <div class="guide-prose">
                <p>
                    That is all there is: no reactions, no read receipts, no time zone, and no way
                    to tell which name is yours. In this guide, the name found in the most chats is
                    taken as yours{#if blank || (ready && summary && summary!.selves.length > 0)}:
                        <GuideValue value={blank ? null : listNames(summary!.selves)} />{/if}.
                    Without the media files, a photo is just
                    <code>
                        &lt;Media omitted&gt;
                    </code>{#if blank || (ready && count('media') > 0)}&nbsp;(<GuideValue
                            value={blank ? null : count('media').toLocaleString()}
                        /> here){/if}, and a deleted message is kept as “This message was deleted”{#if blank || (ready && count('placeholder') > 0)}&nbsp;(<GuideValue
                            value={blank ? null : count('placeholder').toLocaleString()}
                        /> here){/if}.
                </p>
            </div>
        {/if}
    </GuideStep>

    <GuideStep {...step('messages-chats')}>
        <div class="guide-prose">
            <p>
                Each {meta ? 'folder' : 'file'} is one chat, with one person or a group{#if blank || (ready && summary)}:
                    <GuideValue value={blank ? null : summary!.chats.toLocaleString()} />
                    here{#if blank || summary!.groups > 0}, <GuideValue
                            value={blank ? null : summary!.groups.toLocaleString()}
                        />
                        of them {noun(blank ? 2 : summary!.groups, 'a group', 'groups')}{/if}{/if}.
                {#if !meta}In a group, only the members who wrote appear in the file.{/if}
                {#if blank || (ready && chats.length > 0 && chats[0].messages > 0)}
                    The busiest, “<GuideValue value={blank ? null : chats[0].chat} />”, has
                    <GuideValue value={blank ? null : chats[0].messages.toLocaleString()} />
                    {noun(blank ? 2 : chats[0].messages, 'message', 'messages')},
                    <GuideValue value={blank ? null : percent(chats[0].sent / chats[0].messages)} /> of
                    them yours.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="The chats with the most messages, and the share of them that is yours."
            ready={ready && chats.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
        >
            <RankedBars rows={chatRows(chats)} label="Chats by messages" verbatim />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A chat is one long stream of messages, with bursts and silences{#if blank || (ready && gaps.length > 0)}:
                    <GuideValue value={blank ? null : percent(shareUnder(gaps, 2))} /> of the messages
                    here come less than five minutes after the one before{/if}. Nothing in the file
                says where one conversation ends and the next begins, so this guide draws the line
                at a silence of six hours or more{#if blank || (ready && summary && summary!.conversations > 0)}:
                    <GuideValue value={blank ? null : summary!.conversations.toLocaleString()} />
                    conversations in all,
                    <GuideValue
                        value={blank
                            ? null
                            : percent(summary!.startedByYou / summary!.conversations)}
                    />
                    started by you{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every message by the silence before it, in its own chat. From six hours up, it opens a new conversation."
            ready={ready && gaps.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
        >
            <RankedBars rows={gapList} label="Messages by the silence before them" />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Inside a conversation, when the sender changes, the gap before the message is a
                reply time. Only the one-to-one chats count: in a group, a new sender is rarely
                answering you{#if blank || (ready && replies && replies!.myMedianSeconds !== null && replies!.theirMedianSeconds !== null)}.
                    Half of your replies take under
                    <GuideValue value={blank ? null : formatGap(replies!.myMedianSeconds!)} />, half
                    of theirs under
                    <GuideValue
                        value={blank ? null : formatGap(replies!.theirMedianSeconds!)}
                    />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Replies by how long they took, in one-to-one chats."
            ready={ready && hasReplies}
            placeholder={ready ? 'No reply in a one-to-one chat to time yet.' : placeholder}
            placeholderHeight={260}
            onSample={sampleOffer}
            {sampling}
        >
            <div class="columns">
                {#each replyColumns as column (column.id)}
                    <section aria-label={column.title}>
                        <h3>{column.title}</h3>
                        <RankedBars rows={column.rows} label={column.title} />
                    </section>
                {/each}
            </div>
        </GuideFigure>
    </GuideStep>

    <GuideStep {...step('messages-days')}>
        <div class="guide-prose">
            <p>
                Every message has its date and time, so a day can be laid out message by message{#if blank || (ready && day && dayMessages.length > 0)}:
                    <GuideValue value={blank ? null : dayMessages.length.toLocaleString()} />
                    {noun(blank ? 2 : dayMessages.length, 'message', 'messages')} on the day shown{/if}.
                Every day added together, by weekday and hour, gives a week{#if blank || (ready && myPeak)}:
                    you write most on
                    <GuideValue value={blank ? null : `${WEEKDAY_NAMES[myPeak!.dow]}s`} /> around
                    <GuideValue
                        value={blank ? null : hourLabel(myPeak!.hour)}
                    />{#if !blank && theirPeak && myPeak && theirPeak.dow === myPeak.dow && theirPeak.hour === myPeak.hour},
                        and so do the others{:else if blank || theirPeak}, the others on
                        <GuideValue value={blank ? null : `${WEEKDAY_NAMES[theirPeak!.dow]}s`} /> around
                        <GuideValue value={blank ? null : hourLabel(theirPeak!.hour)} />{/if}{/if}.
            </p>
        </div>

        <div class="guide-anchor" id="messages-day">
            <GuideFigure
                caption="Dark ticks are yours, pale ones theirs. Hover or tap one to read it."
                ready={ready && day !== null}
                {placeholder}
                placeholderHeight={150}
                onSample={sampleOffer}
                {sampling}
                bare
            >
                {#if day}
                    <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                    <DayLine {marks} label="Every message of {formatDay(day)}" />
                {/if}
            </GuideFigure>
        </div>

        <GuideFigure
            caption="Messages by weekday and hour, over {period.label}."
            ready={ready && weekCells.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
            controls={sideToggle}
        >
            <div bind:clientWidth={weekWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        weekHourChart(data.cells, {
                            width: Math.max(520, data.width),
                            module: 'messages',
                            label: 'Messages by weekday and hour',
                            legend: 'Messages',
                            format: (value) => value.toLocaleString(),
                            empty: 'No message on this side.',
                        })}
                    data={{ cells: weekCells, width: weekWidth }}
                    share={{ name: 'messages-week', title: 'Messages by weekday and hour' }}
                />
            </div>
        </GuideFigure>

        <div class="guide-prose">
            {#if meta}
                <p>
                    Meta keeps your messages on its servers, so the export goes back years, to the
                    oldest chat you haven’t deleted{#if blank || history.length > 0}, here to <GuideValue
                            value={blank ? null : formatDay(history[0].date)}
                        />{/if}.
                    {#if source === 'messenger'}
                        Since December 2023, Messenger encrypts personal chats end to end, and those
                        come in a download of their own, from Messenger’s settings.{#if blank || history.length > 0}&nbsp;The
                            last message here is from <GuideValue
                                value={blank ? null : formatDay(history[history.length - 1].date)}
                            />.{/if}
                    {/if}
                </p>
            {:else}
                <p>
                    The file goes back as far as the chat’s history on the phone{#if blank || history.length > 0},
                        here to <GuideValue
                            value={blank ? null : formatDay(history[0].date)}
                        />{/if}: a phone set up without restoring a backup starts with none.
                </p>
            {/if}
            <p>
                A day without a message is simply absent from the {meta
                    ? 'export'
                    : 'file'}{#if blank || (ready && summary && summary!.spanDays > 1)}:
                    {#if blank || emptyDays > 0}
                        of the <GuideValue
                            value={blank ? null : summary!.spanDays.toLocaleString()}
                        />
                        days from the first message to the last,
                        <GuideValue value={blank ? null : summary!.days.toLocaleString()} />
                        {noun(blank ? 2 : summary!.days, 'has', 'have')} at least one and
                        <GuideValue value={blank ? null : emptyDays.toLocaleString()} />
                        {noun(blank ? 2 : emptyDays, 'has', 'have')} none{:else}
                        each of the <GuideValue
                            value={blank ? null : summary!.spanDays.toLocaleString()}
                        />
                        days from the first message to the last has at least one{/if}{#if blank || busiest};
                        the busiest, <GuideValue value={blank ? null : formatDay(busiest!.date)} />,
                        has
                        <GuideValue value={blank ? null : busiest!.messages.toLocaleString()} />
                        {noun(blank ? 2 : busiest!.messages, 'message', 'messages')}{/if}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="One dot per message, by date and time of day. Hover a dot to read it; click it to open its day above."
            ready={ready && points.length > 0}
            {placeholder}
            placeholderHeight={480}
            onSample={sampleOffer}
            {sampling}
            bare
        >
            <div class="plot" bind:clientWidth={plotWidth}>
                {#if plotWidth > 0}
                    <ConstellationChart
                        data={points}
                        width={plotWidth}
                        height={plotHeight}
                        {matchedColor}
                        formatTooltip={messageTooltip}
                        onPointPick={(meta) => {
                            if (typeof meta.sentAt === 'string') openDay(meta.sentAt.slice(0, 10));
                        }}
                    />
                {/if}
            </div>
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={ready && days.length > 0}
            {placeholder}
            placeholderHeight={220}
            onSample={sampleOffer}
            {sampling}
        >
            <div bind:clientWidth={stripsWidth}>
                <ChartFrame
                    chartFn={(data) =>
                        yearStripsChart(data.days, {
                            width: Math.max(560, data.width),
                            module: 'messages',
                            legend: 'Messages / day',
                            format: (value) => value.toLocaleString(),
                            onPick: openDay,
                            selected: data.selected,
                        })}
                    data={{ days: dailyMessages(days), width: stripsWidth, selected: day }}
                    share={{ name: 'messages-per-day', title: 'Messages per day' }}
                />
            </div>
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/messages/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/messages/others')}>See Others</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .plot {
        width: 100%;
        min-height: 420px;
    }

    .columns {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 2rem;
    }

    @media (max-width: 720px) {
        .columns {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    h3 {
        margin: 0 0 0.75rem;
        font-size: var(--text-body);
        font-weight: 600;
    }
</style>
