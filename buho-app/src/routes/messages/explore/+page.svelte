<script lang="ts">
    import { networkLabel } from '#lib/data/sources/catalog.ts';
    import { trackControl } from '#lib/analytics.ts';
    import ConversationReader from '#lib/components/visualizations/ConversationReader.svelte';
    import ConversationTimelines from '#lib/components/visualizations/ConversationTimelines.svelte';
    import EmojiTally from '#lib/components/visualizations/EmojiTally.svelte';
    import type { Indicator } from '#lib/components/visualizations/ExplorerIndicators.svelte';
    import ExplorerPanel from '#lib/components/visualizations/ExplorerPanel.svelte';
    import ExplorerShell from '#lib/components/visualizations/ExplorerShell.svelte';
    import MessageSearchResults, {
        type MessageHit,
    } from '#lib/components/visualizations/MessageSearchResults.svelte';
    import {
        getMessageBasePoints,
        type MessageBasePoint,
    } from '#lib/data/queries/messagesQueries.ts';
    import { dowLabel } from '#lib/explorer/crossfilter.ts';
    import { Explorer, YEAR } from '#lib/explorer/explorer.svelte.ts';
    import { SEARCH_KEY, isWordless, termFor, toggleTerm } from '#lib/explorer/search.ts';
    import { formatAt } from '#lib/utils/dates.ts';
    import { tallyEmojis } from '#lib/utils/emoji.ts';
    import { truncate } from '#lib/utils/text.ts';
    import { resolveTimeDomain } from '#lib/visualizations/constellation.ts';
    import { readThread, type ReaderSpot } from '#lib/visualizations/conversations.ts';

    const CONTACT = 'contact';

    const count = (unit: string) => (value: number) => `${value.toLocaleString()} ${unit}`;

    const explorer = new Explorer<MessageBasePoint>({
        module: 'messages',
        load: getMessageBasePoints,
        breakdowns: [
            { key: 'network', field: 'fNetwork', label: 'Network', format: networkLabel },
            { key: 'direction', field: 'fDirection', label: 'Direction' },
            { key: 'msg_type', field: 'fType', label: 'Type' },
            { key: 'media_kind', field: 'fMediaKind', label: 'Attachment' },
            { key: 'reacted', field: 'fReacted', label: 'Reactions' },
            {
                key: 'length',
                label: 'Length',
                of: (message) => message.chars,
                widening: true,
                tails: 0.002,
                unit: 'characters',
            },
            { key: 'dayofweek', field: 'dow', label: 'Day of week', format: dowLabel },
            YEAR,
        ],
        dimensions: [{ key: CONTACT, field: 'fContact' }],
        // Words and characters weigh the same messages by how much was written.
        measures: [
            {
                key: 'messages',
                label: 'Messages',
                hint: 'One unit per message',
                of: () => 1,
                format: count('messages'),
            },
            {
                key: 'words',
                label: 'Words',
                hint: 'Weighted by words written',
                of: (message) => message.words,
                format: count('words'),
            },
            {
                key: 'chars',
                label: 'Characters',
                hint: 'Weighted by characters typed',
                of: (message) => message.chars,
                format: count('characters'),
            },
        ],
        textOf: (message) => message.text,
    });

    const contact = $derived(explorer.selected(CONTACT));

    const indicators = $derived.by((): Indicator[] => {
        const { points } = explorer.selection;
        const words = points.reduce((sum, message) => sum + message.words, 0);
        const chars = points.reduce((sum, message) => sum + message.chars, 0);
        return [
            { value: points.length.toLocaleString(), label: 'messages' },
            { value: words.toLocaleString(), label: 'words' },
            { value: chars.toLocaleString(), label: 'characters' },
        ];
    });

    // Each line says how much of the conversation is yours: a filter on one
    // direction would make that all or nothing on every line, so the timelines
    // ignore it along with their own.
    const conversations = explorer.except(CONTACT, 'direction');
    const history = $derived(resolveTimeDomain(explorer.points));

    // --- Emoji ------------------------------------------------------------------

    /** How many the strip has room for on one line. */
    const EMOJIS = 10;

    /**
     * A search made of emoji alone is the strip's own filter — a click on it —
     * so the strip ignores it, like a pie: the other emoji stay there to be
     * added. A word in the search narrows the strip like everything else.
     */
    const unsearched = explorer.except(SEARCH_KEY);
    const emojis = $derived.by(() => {
        const { points } = explorer.searchTerms.every(isWordless) ? unsearched : explorer.selection;
        return tallyEmojis(
            points.flatMap((message) => message.emojis),
            EMOJIS
        );
    });

    function emojiColor(emoji: string): string | null {
        return explorer.termColors[termFor(explorer.searchTerms, emoji)] ?? null;
    }

    // --- Reader -------------------------------------------------------------------

    /** Messages per page: a whole thread of bubbles at once would stall the tab. */
    const PAGE = 1000;
    const END: ReaderSpot = { focus: null, before: PAGE, after: 150 };
    let spot = $state.raw(END);

    /** Open a conversation, on one of its messages or on its end. */
    function open(name: string | null, focus: number | null, origin: 'bar' | 'search') {
        spot = { ...END, focus };
        explorer.filter(CONTACT, name, origin);
    }

    // The search is the one filter the reader leaves out: a match read without
    // what surrounds it is rarely the whole story, so it marks them instead.
    const thread = $derived(contact === null ? [] : unsearched.points);
    const excerpt = $derived(readThread(thread, spot));
    const bubbles = $derived(
        excerpt.messages.map((message) => ({
            id: message.msgIndex,
            sentAt: message.at,
            sender: message.fSender,
            direction: message.fDirection,
            text: message.text,
            mediaKind: message.fMediaKind,
            reactions: message.reactions,
        }))
    );

    // --- Search results -------------------------------------------------------------

    const RESULTS_PAGE = 100;
    /** How many are shown, and for which query: the next one starts from the top. */
    let shown = $state.raw({ query: '', limit: RESULTS_PAGE });
    const limit = $derived(shown.query === explorer.searchRaw ? shown.limit : RESULTS_PAGE);

    const results = $derived(
        explorer.selection.points
            .slice(-limit)
            .reverse()
            .map((message): MessageHit => ({
                id: message.msgIndex,
                sentAt: message.at,
                contact: message.fContact,
                sender: message.fSender,
                direction: message.fDirection,
                isGroup: message.isGroup,
                text: message.text,
            }))
    );

    function openHit(hit: MessageHit) {
        trackControl('messages-explorer', 'search-result', 'open');
        open(hit.contact, hit.id, 'search');
    }

    function tooltip(message: MessageBasePoint) {
        const text = truncate(message.text, 120);
        const lines = [
            `${message.fSender} · ${networkLabel(message.fNetwork)} · ${formatAt(message.at)}`,
        ];
        if (text) lines.push(text);
        else if (message.fMediaKind !== 'none') lines.push(`[${message.fMediaKind}]`);
        if (message.reactions) lines.push(message.reactions.split(',').join(' '));
        return { title: message.fContact, lines };
    }
</script>

<ExplorerShell
    {explorer}
    {indicators}
    {tooltip}
    searchPlaceholder="Search the messages"
    rightName="conversations"
    rightWidth="calc((100% - 1rem) * 0.36)"
>
    {#snippet right()}
        <ExplorerPanel label="Conversations" stackedHeight="22rem">
            <ConversationTimelines
                points={conversations.points}
                domain={explorer.window.time ?? history}
                measure={explorer.measure}
                selected={contact}
                onSelect={(name) => open(name, null, 'bar')}
            />
        </ExplorerPanel>

        {#if contact !== null}
            <ExplorerPanel label="Conversation reader" stackedHeight="22rem">
                <ConversationReader
                    {contact}
                    messages={bubbles}
                    total={thread.length}
                    later={excerpt.later}
                    isGroup={thread.some((message) => message.isGroup)}
                    onLoadEarlier={() => (spot = { ...spot, before: spot.before + PAGE })}
                    onLoadLater={() => (spot = { ...spot, after: spot.after + PAGE })}
                    onClose={() => open(null, null, 'bar')}
                    terms={explorer.searchTerms}
                    colors={explorer.termColors}
                    hits={excerpt.hits}
                    focusId={excerpt.focus}
                    onFocus={(focus) => (spot = { ...END, focus })}
                />
            </ExplorerPanel>
        {:else if explorer.searching}
            <ExplorerPanel label="Search results" stackedHeight="22rem">
                <MessageSearchResults
                    hits={results}
                    total={explorer.selection.points.length}
                    terms={explorer.searchTerms}
                    colors={explorer.termColors}
                    onOpen={openHit}
                    onShowMore={() =>
                        (shown = { query: explorer.searchRaw, limit: limit + RESULTS_PAGE })}
                />
            </ExplorerPanel>
        {/if}

        <div class="emoji-strip">
            <EmojiTally
                {emojis}
                hint="Emojis typed in the current selection — reactions not counted. Click one to search for it."
                onSelect={(emoji) =>
                    explorer.setSearch(toggleTerm(explorer.searchRaw, emoji), 'emoji')}
                termColor={emojiColor}
            />
        </div>
    {/snippet}
</ExplorerShell>

<style>
    .emoji-strip {
        flex: none;
        min-width: 0;
        padding-top: 0.5rem;
        border-top: 1px solid hsl(var(--border));
    }
</style>
