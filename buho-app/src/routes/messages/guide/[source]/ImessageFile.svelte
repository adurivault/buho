<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import type { ChatsSummary, ReactionCount } from '#lib/data/queries/messagesGuideQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { imessageListing } from '#lib/visualizations/messagesGuide.ts';
    import { percent } from '#lib/utils/format.ts';
    import Extras from './Extras.svelte';
    import Reactions from './Reactions.svelte';

    /** Apple's Messages database: a row per message, in tables that point at one another. */
    interface Props {
        summary: ChatsSummary | undefined;
        reactions: ReactionCount[];
    }

    let { summary, reactions }: Props = $props();

    const { guide } = $derived(getGuideContext());
    const { blank, ready } = $derived(guide);
</script>

<div class="guide-prose">
    <p>
        <code>chat.db</code> is the file the Messages app itself works from, a database made of
        tables. Every message is a row of the one called <code>message</code>, whether it went out
        as an iMessage or as a plain SMS. The columns that matter here, on one row:
    </p>
</div>

<JsonListing lines={imessageListing()} label="A row of the message table" syntax="sqlite" />

<div class="guide-prose">
    <p>
        The text is often missing from its own column: recent systems leave <code>text</code> empty
        and put the message in <code>attributedBody</code>, packed with its fonts and links, where
        it can still be dug out. A column says which messages are yours, so there is nothing to
        guess. But there isn’t a single name in the file. People are their phone number or their
        email address, <code>handle</code> in Apple’s words, and the names stay in Contacts, which is
        another database.
    </p>
    <p>
        Photos, videos and voice messages have a table to themselves, which says what each one is;
        the files are in a folder next door<Extras {summary} />. A message its sender unsent leaves
        an empty row{#if blank || (ready && summary && summary.unsent > 0)}&nbsp;(<GuideValue
                value={() => summary!.unsent.toLocaleString()}
            /> here){/if}.
    </p>
    <p>
        A reaction is a message like any other to the database: a row of its own, with a number for
        the heart or the thumb and the id of the message it is on. Taking it back adds one more row.
        Put together again{#if blank || (ready && summary && summary.reactions > 0)}, there are
            <GuideValue value={() => summary!.reactions.toLocaleString()} /> here, on <GuideValue
                value={() => percent(summary!.reacted / summary!.messages)}
            /> of the messages{:else}, they go back on the message they were for{/if}.
    </p>
</div>

<Reactions {reactions} />
