<script lang="ts">
    import { resolve } from '$app/paths';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { themeStore } from '#lib/stores/themeStore.svelte.ts';
    import { moduleById } from '#lib/data/modules.ts';
    import { SITE_URL } from '#lib/seo.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideNote from '#lib/components/guide/GuideNote.svelte';
    import GuideStart from '#lib/components/guide/GuideStart.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import DayLine from '#lib/components/guide/DayLine.svelte';
    import DayPicker from '#lib/components/guide/DayPicker.svelte';
    import RankedBars from '#lib/components/guide/RankedBars.svelte';
    import ChartFrame from '#lib/components/ChartFrame.svelte';
    import ConstellationChart from '#lib/components/visualizations/ConstellationChart.svelte';

    import {
        getChatDays,
        getChatPoints,
        getChatsSummary,
        getDayMessages,
        getGapBins,
        getReplyTimes,
        getStoredMessage,
        type ChatDay,
        type ChatPoint,
        type ChatsSummary,
        type DayMessage,
        type GapBin,
        type ReplyTimes,
        type StoredMessage,
    } from '#lib/data/queries/messagesGuideQueries.ts';
    import { yearStripsChart } from '#lib/visualizations/d3/yearStrips.ts';
    import { peakColor } from '#lib/visualizations/themeColors.ts';
    import { percent } from '#lib/visualizations/listeningGuide.ts';
    import {
        EXAMPLE_MESSAGE,
        SESSION_BIN,
        busiestDay,
        chatListing,
        dailyMessages,
        dateListing,
        excerpt,
        filesListing,
        focusDay,
        formatGap,
        gapRows,
        grammarListing,
        messageListing,
        messageMarks,
        shareUnder,
    } from '#lib/visualizations/messagesGuide.ts';

    /**
     * What a WhatsApp chat export holds, read the way it is built: the files,
     * one line, what the lines leave unsaid, then one message, one day, and
     * every message with what Buho works out from their times.
     *
     * Short sentences between figures. Every sentence holds for any export and
     * is rendered on the server for whoever arrives from a search; the reader's
     * own figures sit apart, in the notes. It describes the data and how to read
     * it, and draws no conclusion about the person.
     *
     * The figures read the WhatsApp rows only: a Messenger or Instagram message
     * never went through the file this guide explains.
     */

    const messages = moduleById('messages');

    const STEPS = [
        { id: 'messages-files', title: 'One file per chat', part: 'The file' },
        { id: 'messages-line', title: 'One line per message' },
        { id: 'messages-dates', title: 'Day first, or month first' },
        { id: 'messages-lines', title: 'Lines that are not quite messages' },
        { id: 'messages-names', title: 'Names, and which one is you' },
        { id: 'messages-missing', title: 'What the file leaves out' },
        { id: 'messages-row', title: 'One message, as Buho reads it', part: 'Zoom in' },
        { id: 'messages-day', title: 'One day, rebuilt' },
        { id: 'messages-every', title: 'Every message', part: 'Zoom out' },
        { id: 'messages-conversations', title: 'Where a conversation ends' },
        { id: 'messages-replies', title: 'How long a reply takes' },
        { id: 'messages-totals', title: 'Totals' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Inside a WhatsApp chat export';
    const DESCRIPTION =
        'What a WhatsApp chat export holds: one text file per chat, one line per message, and what can be read from it — dates, names, media, deleted messages, reply times.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/messages/guide`,
        about: { '@type': 'Thing', name: 'WhatsApp chat export' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /* --- the export, once there is one ------------------------------------ */

    const hasData = $derived(dataStore.loaded.messages && !dataStore.isLoading);
    const sample = $derived(dataStore.isSample('messages'));
    const noteLabel = $derived(sample ? 'In the sample' : 'In your export');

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

    let loaded = $state(false);
    let summary = $state<ChatsSummary | null>(null);
    let days = $state.raw<ChatDay[]>([]);
    let points = $state.raw<ChatPoint[]>([]);
    let gaps = $state<GapBin[]>([]);
    let replies = $state<ReplyTimes | null>(null);

    // One pass over a table the import has already finished building. Dropped
    // when the messages go and read again when they are back, since a new chat
    // changes every figure.
    let reading = false;
    $effect(() => {
        if (!hasData) {
            loaded = false;
            return;
        }
        if (loaded || reading) return;
        reading = true;
        (async () => {
            try {
                [summary, days, points, gaps, replies] = await Promise.all([
                    getChatsSummary(),
                    getChatDays(),
                    getChatPoints(),
                    getGapBins(),
                    getReplyTimes(),
                ]);
                loaded = true;
            } finally {
                reading = false;
            }
        })();
    });

    /** Messages are loaded, and some of them came from WhatsApp. */
    const ready = $derived(hasData && loaded && (summary?.messages ?? 0) > 0);
    /** Messages are loaded, but none from a WhatsApp chat. */
    const otherServices = $derived(hasData && loaded && (summary?.messages ?? 0) === 0);
    const placeholder = $derived(
        !hasData
            ? 'Drawn from your export, in this tab, once it is loaded.'
            : otherServices
              ? 'Drawn once a WhatsApp chat is loaded: the messages here come from another service.'
              : 'Reading your export…'
    );
    const sampleOffer = $derived(hasData ? undefined : loadSample);

    /* --- one day, one message ----------------------------------------------- */

    const dayList = $derived(days.map((day) => day.date));
    let picked = $state<string | null>(null);
    /** The day on screen: the one picked, or a full but ordinary one. */
    const day = $derived(picked && dayList.includes(picked) ? picked : focusDay(days));

    function openDay(date: string) {
        picked = date;
        document.getElementById('messages-day')?.scrollIntoView({ behavior: 'smooth' });
    }

    let dayMessages = $state.raw<DayMessage[]>([]);
    /** The picked message, by its place in the day. */
    let selectedIndex = $state<number | null>(null);
    let messagesFor: string | null = null;
    $effect(() => {
        const current = ready ? day : null;
        if (!current) {
            messagesFor = null;
            dayMessages = [];
            selectedIndex = null;
            return;
        }
        if (current === messagesFor) return;
        messagesFor = current;
        getDayMessages(current).then((rows) => {
            if (messagesFor !== current) return;
            dayMessages = rows;
            // Opens on one of yours that answers something, so the row shows a reply.
            const opening = rows.findIndex(
                (row, index) =>
                    index > 0 && row.direction === 'sent' && rows[index - 1].direction !== 'sent'
            );
            selectedIndex = rows.length === 0 ? null : Math.max(0, opening);
        });
    });

    const marks = $derived(messageMarks(dayMessages));
    const daySent = $derived(dayMessages.filter((row) => row.direction === 'sent').length);
    const dayChats = $derived(new Set(dayMessages.map((row) => row.chat)).size);

    let storedRow = $state<StoredMessage | null>(null);
    let rowFor: number | null = null;
    $effect(() => {
        const key = selectedIndex === null ? null : (dayMessages[selectedIndex]?.msgIndex ?? null);
        if (key === null) {
            rowFor = null;
            storedRow = null;
            return;
        }
        if (key === rowFor) return;
        rowFor = key;
        getStoredMessage(key).then((row) => {
            if (rowFor === key) storedRow = row;
        });
    });

    const ownRow = $derived(ready && storedRow !== null);
    const rowLines = $derived(messageListing(ownRow && storedRow ? storedRow : EXAMPLE_MESSAGE));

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

    const busiest = $derived(busiestDay(days));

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

    /** Names in a sentence: "Alex", "Alex and Alexandre", "A, B and C". */
    function listNames(names: string[]): string {
        if (names.length <= 1) return names[0] ?? '';
        return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    }

    const count = (kind: string) => summary?.kinds[kind] ?? 0;

    let stripsWidth = $state(0);
</script>

<Seo
    title="WhatsApp chat export, explained line by line — Buho"
    description={DESCRIPTION}
    jsonLd={articleLd}
/>

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Messages guide" title={TITLE}>
        {#snippet lede()}
            <p>
                WhatsApp exports each chat as a plain text file, one line per message. This guide
                starts from those lines, zooms in to one message and one day, then back out to all
                of them.
            </p>
        {/snippet}

        {#if hasData}
            <GuideNote label={noteLabel}>
                {#if ready && summary}
                    <strong>{summary.messages.toLocaleString()}</strong>
                    {summary.messages === 1 ? 'message' : 'messages'} in
                    <strong>{summary.chats.toLocaleString()}</strong>
                    {summary.chats === 1
                        ? 'chat'
                        : 'chats'}{#if summary.firstDate && summary.lastDate}, from
                        <strong>{formatDay(summary.firstDate)}</strong> to
                        <strong>{formatDay(summary.lastDate)}</strong>{/if}.
                    {#if sample}Invented, but shaped like real chats.{/if}
                {:else if otherServices}
                    None of the messages loaded comes from WhatsApp, so the figures here stay empty.
                    The Explorer and Others draw them all.
                {:else}
                    Reading your export…
                {/if}
            </GuideNote>
        {:else}
            <GuideStart module={messages} onSample={loadSample} {sampling} />
        {/if}
    </GuideHero>

    <GuideStep {...step('messages-files')} kicker="WhatsApp Chat with ….txt">
        <div class="guide-prose">
            <p>
                WhatsApp exports one chat at a time, from the phone, as a plain text file. Export
                five chats and you have five files.
            </p>
        </div>

        <JsonListing
            lines={filesListing(ready && summary ? summary : null)}
            label="An export of a few chats"
        />

        <div class="guide-prose">
            <p>Buho takes the name of the chat from the name of the file.</p>
        </div>
    </GuideStep>

    <GuideStep {...step('messages-line')} kicker="date, time - name: text">
        <div class="guide-prose">
            <p>
                Each message opens a line: the date, the time, the sender's name, a colon, then the
                text. How the date and time look depends on the phone and its settings.
            </p>
        </div>

        <JsonListing lines={grammarListing} label="One message, as three phones write it" />

        <div class="guide-prose">
            <p>There is no time zone, only the clock time as the phone wrote it.</p>
        </div>
    </GuideStep>

    <GuideStep {...step('messages-dates')} kicker="dd/mm or mm/dd">
        <div class="guide-prose">
            <p>The file never says which number is the day.</p>
        </div>

        <JsonListing lines={dateListing} label="Three dates, and how many ways to read each" />

        <div class="guide-prose">
            <p>
                Buho reads every date in a file before reading any message. The first one that can
                only be read one way decides for the whole file. If none can, the day comes first.
            </p>
        </div>
    </GuideStep>

    <GuideStep {...step('messages-lines')} kicker="<Media omitted>">
        <div class="guide-prose">
            <p>Most lines are messages. A few are not quite.</p>
        </div>

        <JsonListing lines={chatListing} label="A few minutes of a chat" />

        <div class="guide-prose">
            <p>
                A line with no date belongs to the message above it. A notice from WhatsApp has no
                sender, so Buho leaves it out.
            </p>
        </div>

        {#if ready && summary}
            <GuideNote label={noteLabel}>
                Of the <strong>{summary.messages.toLocaleString()}</strong> messages,
                <strong>{count('media').toLocaleString()}</strong> are media,
                <strong>{count('link').toLocaleString()}</strong> links and
                <strong>{count('placeholder').toLocaleString()}</strong> deleted.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('messages-names')} kicker="sender">
        <div class="guide-prose">
            <p>
                Names are spelled the way the phone's contacts spell them. Someone who is not in
                those contacts appears as a phone number.
            </p>
            <p>
                Nothing in the file says which name is yours. Buho takes the name that writes in
                every chat; with a single chat, the one who wrote the most. A chat where more than
                two names write is a group.
            </p>
        </div>

        {#if ready && summary && summary.selves.length > 0}
            <GuideNote label={noteLabel}>
                Buho took <strong>{listNames(summary.selves)}</strong> for you.
                <strong>{summary.groups.toLocaleString()}</strong> of the
                <strong>{summary.chats.toLocaleString()}</strong>
                {summary.chats === 1 ? 'chat is a group' : 'chats are groups'}, and
                <strong>{summary.senders.toLocaleString()}</strong> names write in them.
            </GuideNote>
        {/if}

        <div class="guide-prose">
            <p>
                If that guess is wrong, every message flips: yours read as theirs. A second chat
                with someone else settles it, since only your name is in both.
            </p>
        </div>
    </GuideStep>

    <GuideStep {...step('messages-missing')} kicker="no reactions · no read receipts">
        <div class="guide-prose">
            <p>
                The file keeps who wrote what, and when. It leaves out reactions, whether a message
                was read, and which message a reply was quoting.
            </p>
            <p>
                Exported without media, a photo is only the words <code>
                    &lt;Media omitted&gt;
                </code>. A very long chat can come out without its oldest messages: WhatsApp caps
                how many one export holds.
            </p>
        </div>
    </GuideStep>

    <GuideStep {...step('messages-row')} kicker="one row">
        <div class="guide-prose">
            <p>
                Buho turns each message into one row. The first fields come from the line; the last
                ones are worked out from the messages around it.
                {#if ownRow}This one is the message picked in the next step.{:else}This one is
                    Alex's answer above.{/if}
            </p>
        </div>

        <JsonListing
            lines={rowLines}
            label={ownRow ? 'The message you picked, as Buho stores it' : 'An example message'}
        />
    </GuideStep>

    <GuideStep {...step('messages-day')} kicker="one day">
        <div class="guide-prose">
            <p>The messages of one day, every chat together.</p>
        </div>

        <GuideFigure
            caption="Dark ticks are yours, pale ones theirs. Click a message to show its row in step 7."
            ready={ready && day !== null}
            {placeholder}
            placeholderHeight={150}
            onSample={sampleOffer}
            {sampling}
            bare
        >
            {#if day}
                <DayPicker days={dayList} {day} onChange={(next) => (picked = next)} />
                <DayLine
                    {marks}
                    selected={selectedIndex === null ? null : String(selectedIndex)}
                    label="Every message of {formatDay(day)}"
                    onSelect={(id) => (selectedIndex = Number(id))}
                />
            {/if}
        </GuideFigure>

        {#if ready && day && dayMessages.length > 0}
            <GuideNote label={noteLabel}>
                <strong>{dayMessages.length.toLocaleString()}</strong>
                {dayMessages.length === 1 ? 'message' : 'messages'} that day, in
                <strong>{dayChats}</strong>
                {dayChats === 1 ? 'chat' : 'chats'}, <strong>{daySent.toLocaleString()}</strong> of them
                yours.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('messages-every')} kicker="timestamp">
        <div class="guide-prose">
            <p>All the messages, by date and by time of day.</p>
        </div>

        <GuideFigure
            caption="Hover a dot to read the message. Click one to open its day in step 8."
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
            caption="One row per year, one column per day. Click a day to open it in step 8."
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

        {#if ready && busiest}
            <GuideNote label={noteLabel}>
                Busiest day: <strong>{formatDay(busiest.date)}</strong>, with
                <strong>{busiest.messages.toLocaleString()}</strong>
                {busiest.messages === 1 ? 'message' : 'messages'}.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('messages-conversations')} kicker="gap_seconds · is_session_start">
        <div class="guide-prose">
            <p>
                A chat is one long stream of lines. Buho cuts it into conversations wherever six
                hours pass without a message.
            </p>
        </div>

        <GuideFigure
            caption="Every message by the silence before it, in its own chat. A message after six hours or more opens a conversation: is_session_start."
            ready={ready && gaps.length > 0}
            {placeholder}
            placeholderHeight={300}
            onSample={sampleOffer}
            {sampling}
        >
            <RankedBars rows={gapList} label="Messages by the silence before them" />
        </GuideFigure>

        {#if ready && summary && gaps.length > 0}
            <GuideNote label={noteLabel}>
                <strong>{percent(shareUnder(gaps, 2))}</strong> of the messages come less than five
                minutes after the one before.
                <strong>{summary.conversations.toLocaleString()}</strong>
                {summary.conversations === 1 ? 'conversation' : 'conversations'} in all.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('messages-replies')} kicker="reply_delay_seconds">
        <div class="guide-prose">
            <p>
                When the sender changes inside a conversation, the gap before the message is a reply
                time.
            </p>
        </div>

        <GuideFigure
            caption="Replies by how long they took, in one-to-one chats: in a group, a new sender is rarely answering you."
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

        {#if ready && replies && replies.myMedianSeconds !== null && replies.theirMedianSeconds !== null}
            <GuideNote label={noteLabel}>
                Half of your replies take under
                <strong>{formatGap(replies.myMedianSeconds)}</strong>; half of theirs under
                <strong>{formatGap(replies.theirMedianSeconds)}</strong>.
            </GuideNote>
        {/if}
    </GuideStep>

    <GuideStep {...step('messages-totals')} kicker="every line">
        {#if ready && summary}
            <div class="guide-tiles" aria-label="Totals, {noteLabel.toLowerCase()}">
                <div class="guide-tile">
                    <span class="guide-tile-value">{summary.messages.toLocaleString()}</span>
                    <span class="guide-tile-label">messages</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{summary.chats.toLocaleString()}</span>
                    <span class="guide-tile-label">chats</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{summary.words.toLocaleString()}</span>
                    <span class="guide-tile-label">words</span>
                </div>
                <div class="guide-tile">
                    <span class="guide-tile-value">{summary.days.toLocaleString()}</span>
                    <span class="guide-tile-label">days with a message</span>
                </div>
            </div>
        {:else}
            <GuideFigure
                caption="The messages, chats, words and days of the export."
                ready={false}
                {placeholder}
                placeholderHeight={110}
            >
                <div></div>
            </GuideFigure>
        {/if}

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
