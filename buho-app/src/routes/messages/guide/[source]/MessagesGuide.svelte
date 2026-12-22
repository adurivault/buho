<script lang="ts">
    import { resolve } from '$app/paths';
    import { Guide } from '#lib/guide/guide.svelte.ts';
    import { busiestDay } from '#lib/guide/days.ts';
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
        type ChatPoint,
        type GuideNetwork,
    } from '#lib/data/queries/messagesGuideQueries.ts';
    import { formatDay, hourLabel } from '#lib/utils/dates.ts';
    import { percent, plural } from '#lib/utils/format.ts';
    import { WEEKDAY_NAMES, peakCell } from '#lib/visualizations/d3/weekHour.ts';
    import {
        SESSION_BIN,
        chatListing,
        chatRows,
        excerpt,
        extraParts,
        formatGap,
        gapRows,
        messageMarks,
        metaListing,
        reactionRows,
        shareUnder,
    } from '#lib/visualizations/messagesGuide.ts';

    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import GuideConstellation from '#lib/components/guide/GuideConstellation.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideShell from '#lib/components/guide/GuideShell.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import GuideWeek from '#lib/components/guide/GuideWeek.svelte';
    import GuideYearStrips from '#lib/components/guide/GuideYearStrips.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import MeasureToggle from '#lib/components/visualizations/MeasureToggle.svelte';

    /**
     * What one service's export of your messages records, told by what a
     * reader learns from it, in three parts: the file and what it leaves out;
     * the chats, where a conversation ends and how long a reply takes; then
     * one day, a week, and how far back it all goes. WhatsApp writes a text
     * file per chat; Messenger and Instagram, both Meta's, the same JSON, which
     * also has the photos, the unsent messages and the reactions.
     *
     * The figures read the guide's own service only: a Messenger message never
     * went through WhatsApp's text file.
     */
    interface Props {
        /** The service, for as long as the guide is on screen. */
        source: GuideNetwork;
    }

    let { source }: Props = $props();

    /** Messenger and Instagram: Meta's JSON, the reactions in it. */
    const meta = $derived(source !== 'whatsapp');

    const STEPS = $derived([
        { id: 'messages-file', title: meta ? 'One folder per chat' : 'One line per message' },
        { id: 'messages-chats', title: 'Chats and conversations' },
        { id: 'messages-days', title: 'From one day to years' },
    ]);

    const guide = new Guide({
        module: 'messages',
        // svelte-ignore state_referenced_locally
        source,
        rows: 'messages',
        read: (range) => ({
            summary: getChatsSummary(source, range),
            history: getChatDays(source),
            chats: getChatRanking(source, undefined, range),
            points: getChatPoints(source, range),
            gaps: getGapBins(source, range),
            replies: getReplyTimes(source, range),
            everyone: getChatWeekHours(source, null, range),
            mine: getChatWeekHours(source, 'sent', range),
            theirs: getChatWeekHours(source, 'received', range),
            reactions: getReactionRanking(source, undefined, range),
        }),
        holds: ({ summary }) => summary.messages > 0,
    });
    const { blank, ready, day, days, history, period, spanDays, emptyDays } = $derived(guide);
    const summary = $derived(guide.figures?.summary);
    const chats = $derived(guide.figures?.chats ?? []);
    const points = $derived(guide.figures?.points ?? []);
    const gaps = $derived(guide.figures?.gaps ?? []);
    const replies = $derived(guide.figures?.replies);
    const reactions = $derived(guide.figures?.reactions ?? []);

    /* --- what the prose quotes -------------------------------------------------- */

    const count = (kind: string) => summary?.kinds[kind] ?? 0;
    const extras = $derived(extraParts(summary ?? null));
    const busiest = $derived(busiestDay(days));
    const myPeak = $derived(peakCell(guide.figures?.mine ?? []));
    const theirPeak = $derived(peakCell(guide.figures?.theirs ?? []));

    /** Names in a sentence: "Alex", "Alex and Alexandre", "A, B and C". */
    function listNames(names: string[]): string {
        if (names.length <= 1) return names[0] ?? '';
        return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    }

    /* --- one day, then every week -------------------------------------------------- */

    const messages = guide.ofDay((date) => getDayMessages(source, date));
    const dayMessages = $derived(messages.value);
    const marks = $derived(messageMarks(dayMessages));

    const SIDES = [
        { key: 'everyone', label: 'All' },
        { key: 'mine', label: 'Yours' },
        { key: 'theirs', label: 'Theirs' },
    ];
    let side = $state<'everyone' | 'mine' | 'theirs'>('everyone');
    const week = $derived(guide.figures?.[side] ?? []);

    function messageTooltip({ chat, sender, text, at }: ChatPoint) {
        return {
            title: chat,
            lines: [
                `${sender} · ${formatDay(at)}, ${at.slice(11, 16)}`,
                ...(text ? [excerpt(text)] : []),
            ],
        };
    }

    /* --- replies ------------------------------------------------------------------- */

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
        replies !== undefined && replies.mine.length + replies.theirs.length > 0
    );
</script>

{#snippet sideToggle()}
    <MeasureToggle
        label="Messages"
        options={SIDES}
        value={side}
        onChange={(key) => (side = key as typeof side)}
    />
{/snippet}

<GuideShell
    {guide}
    steps={STEPS}
    unit={{ one: 'message', many: 'messages' }}
    sample="invented chats"
>
    {#snippet lede()}
        {#if source === 'messenger'}
            Facebook’s “Download your information”, asked for in JSON, has a folder for each of your
            Messenger chats: every message, with its sender, its time and its reactions.
        {:else if source === 'instagram'}
            Instagram’s “Download your information”, asked for in JSON, has a folder for each of
            your chats in direct messages: every message, with its sender, its time and its
            reactions.
        {:else}
            A WhatsApp chat export is just a text file. Every message is in it, with its date, time
            and sender: enough to see when you write, to whom, and how fast the replies come.
        {/if}
    {/snippet}
    {#snippet detail()}
        in <GuideValue value={() => summary!.chats.toLocaleString()} />
        {plural(summary?.chats, 'chat')}, <GuideValue
            value={() => summary!.words.toLocaleString()}
        />
        {plural(summary?.words, 'word')}
    {/snippet}

    <GuideStep id="messages-file">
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
                        <GuideValue value={() => listNames(summary!.selves)} />{/if}.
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
                            value={() => summary!.unsent.toLocaleString()}
                        /> here){/if}. And every reaction is there, with who gave it{#if blank || (ready && summary && summary!.reactions > 0)}:
                        <GuideValue value={() => summary!.reactions.toLocaleString()} /> here, on <GuideValue
                            value={() => percent(summary!.reacted / summary!.messages)}
                        /> of the messages{/if}.
                </p>
            </div>

            <GuideFigure
                caption="The reactions used most, and the share of them on your messages."
                ready={reactions.length > 0}
                empty="No reaction in this export."
                placeholderHeight={240}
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
                        <GuideValue value={() => listNames(summary!.selves)} />{/if}. Without the
                    media files, a photo is just
                    <code>
                        &lt;Media omitted&gt;
                    </code>{#if blank || (ready && count('media') > 0)}&nbsp;(<GuideValue
                            value={() => count('media').toLocaleString()}
                        /> here){/if}, and a deleted message is kept as “This message was deleted”{#if blank || (ready && count('placeholder') > 0)}&nbsp;(<GuideValue
                            value={() => count('placeholder').toLocaleString()}
                        /> here){/if}.
                </p>
            </div>
        {/if}
    </GuideStep>

    <GuideStep id="messages-chats">
        <div class="guide-prose">
            <p>
                Each {meta ? 'folder' : 'file'} is one chat, with one person or a group{#if blank || (ready && summary)}:
                    <GuideValue value={() => summary!.chats.toLocaleString()} />
                    here{#if blank || summary!.groups > 0}, <GuideValue
                            value={() => summary!.groups.toLocaleString()}
                        />
                        of them {plural(summary?.groups, 'a group', 'groups')}{/if}{/if}.
                {#if !meta}In a group, only the members who wrote appear in the file.{/if}
                {#if blank || (ready && chats.length > 0 && chats[0].messages > 0)}
                    The busiest, “<GuideValue value={() => chats[0].chat} />”, has
                    <GuideValue value={() => chats[0].messages.toLocaleString()} />
                    {plural(chats[0]?.messages, 'message')},
                    <GuideValue value={() => percent(chats[0].sent / chats[0].messages)} /> of them yours.
                {/if}
            </p>
        </div>

        <GuideFigure
            caption="The chats with the most messages, and the share of them that is yours."
            ready={chats.length > 0}
            placeholderHeight={300}
        >
            <RankedBars rows={chatRows(chats)} label="Chats by messages" verbatim />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                A chat is one long stream of messages, with bursts and silences{#if blank || (ready && gaps.length > 0)}:
                    <GuideValue value={() => percent(shareUnder(gaps, 2))} /> of the messages here come
                    less than five minutes after the one before{/if}. Nothing in the file says where
                one conversation ends and the next begins, so this guide draws the line at a silence
                of six hours or more{#if blank || (ready && summary && summary!.conversations > 0)}:
                    <GuideValue value={() => summary!.conversations.toLocaleString()} />
                    conversations in all,
                    <GuideValue
                        value={() => percent(summary!.startedByYou / summary!.conversations)}
                    />
                    started by you{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Every message by the silence before it, in its own chat. From six hours up, it opens a new conversation."
            ready={gaps.length > 0}
            placeholderHeight={300}
        >
            <RankedBars rows={gapRows(gaps)} label="Messages by the silence before them" />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                Inside a conversation, when the sender changes, the gap before the message is a
                reply time. Only the one-to-one chats count: in a group, a new sender is rarely
                answering you{#if blank || (ready && replies && replies!.myMedianSeconds !== null && replies!.theirMedianSeconds !== null)}.
                    Half of your replies take under
                    <GuideValue value={() => formatGap(replies!.myMedianSeconds!)} />, half of
                    theirs under
                    <GuideValue value={() => formatGap(replies!.theirMedianSeconds!)} />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="Replies by how long they took, in one-to-one chats."
            ready={hasReplies}
            empty="No reply in a one-to-one chat to time yet."
            placeholderHeight={260}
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

    <GuideStep id="messages-days">
        <div class="guide-prose">
            <p>
                Every message has its date and time, so a day can be laid out message by message{#if blank || (ready && day && dayMessages.length > 0)}:
                    <GuideValue value={() => dayMessages.length.toLocaleString()} />
                    {plural(dayMessages.length, 'message')} on the day shown{/if}. Every day added
                together, by weekday and hour, gives a week{#if blank || (ready && myPeak)}: you
                    write most on
                    <GuideValue value={() => `${WEEKDAY_NAMES[myPeak!.dow]}s`} /> around
                    <GuideValue
                        value={() => hourLabel(myPeak!.hour)}
                    />{#if !blank && theirPeak && myPeak && theirPeak.dow === myPeak.dow && theirPeak.hour === myPeak.hour},
                        and so do the others{:else if blank || theirPeak}, the others on
                        <GuideValue value={() => `${WEEKDAY_NAMES[theirPeak!.dow]}s`} /> around
                        <GuideValue value={() => hourLabel(theirPeak!.hour)} />{/if}{/if}.
            </p>
        </div>

        <GuideFigure
            id="messages-day"
            caption="Dark ticks are yours, pale ones theirs. Hover or tap one to read it."
            placeholderHeight={150}
            bare
        >
            {#if day}
                <DayPicker />
                <DayLine {marks} label="Every message of {formatDay(day)}" />
            {/if}
        </GuideFigure>

        <GuideFigure
            caption="Messages by weekday and hour, over {period.label}."
            ready={week.length > 0}
            empty="No message on this side."
            placeholderHeight={300}
            controls={sideToggle}
        >
            <GuideWeek cells={week} label="Messages by weekday and hour" legend="Messages" />
        </GuideFigure>

        <div class="guide-prose">
            {#if meta}
                <p>
                    Meta keeps your messages on its servers, so the export goes back years, to the
                    oldest chat you haven’t deleted{#if blank || history.length > 0}, here to <GuideValue
                            value={() => formatDay(history[0].date)}
                        />{/if}.
                    {#if source === 'messenger'}
                        Since December 2023, Messenger encrypts personal chats end to end, and those
                        come in a download of their own, from Messenger’s settings.{#if blank || history.length > 0}&nbsp;The
                            last message here is from <GuideValue
                                value={() => formatDay(history[history.length - 1].date)}
                            />.{/if}
                    {/if}
                </p>
            {:else}
                <p>
                    The file goes back as far as the chat’s history on the phone{#if blank || history.length > 0},
                        here to <GuideValue value={() => formatDay(history[0].date)} />{/if}: a
                    phone set up without restoring a backup starts with none.
                </p>
            {/if}
            <p>
                A day without a message is simply absent from the {meta
                    ? 'export'
                    : 'file'}{#if blank || (ready && spanDays > 1)}:
                    {#if blank || emptyDays > 0}
                        of the <GuideValue value={() => spanDays.toLocaleString()} />
                        days from the first message to the last,
                        <GuideValue value={() => days.length.toLocaleString()} />
                        {plural(days.length, 'has', 'have')} at least one and
                        <GuideValue value={() => emptyDays.toLocaleString()} />
                        {plural(emptyDays, 'has', 'have')} none{:else}
                        each of the <GuideValue value={() => spanDays.toLocaleString()} />
                        days from the first message to the last has at least one{/if}{#if blank || busiest};
                        the busiest, <GuideValue value={() => formatDay(busiest!.date)} />, has
                        <GuideValue value={() => busiest!.value.toLocaleString()} />
                        {plural(busiest?.value, 'message')}{/if}{/if}.
            </p>
        </div>

        <GuideFigure
            caption="One dot per message, by date and time of day. Hover a dot to read it; click it to open its day above."
            ready={points.length > 0}
            placeholderHeight={480}
            bare
        >
            <GuideConstellation {points} tooltip={messageTooltip} />
        </GuideFigure>

        <GuideFigure
            caption="One row per year, one column per day. Click a day to open it above."
            ready={days.length > 0}
            placeholderHeight={220}
        >
            <GuideYearStrips
                legend="Messages / day"
                share={{ name: 'messages-per-day', title: 'Messages per day' }}
            />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/messages/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/messages/others')}>See Others</a>
        </div>
    </GuideStep>
</GuideShell>

<style>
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
