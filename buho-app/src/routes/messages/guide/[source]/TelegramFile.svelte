<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import type { ChatsSummary, ReactionCount } from '#lib/data/queries/messagesGuideQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { listNames, telegramListing } from '#lib/visualizations/messagesGuide.ts';
    import { percent } from '#lib/utils/format.ts';
    import Extras from './Extras.svelte';
    import Reactions from './Reactions.svelte';

    /** Telegram Desktop's one file: every chat in it, a JSON object per message. */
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
        The whole account fits in a single file, <code>result.json</code>: your name and number at
        the top, then a list of chats, each with its messages from the first to the last. A message
        looks like this:
    </p>
</div>

<JsonListing lines={telegramListing} label="A message of result.json" />

<div class="guide-prose">
    <p>
        The time is written twice: once as a clock showed it on the computer that made the export,
        wherever you were when you wrote, and once as an instant. Everybody has a number beside
        their name, <code>from_id</code>, which stays the same when they change their name. Yours is
        at the top of the file, so there is no doubt about which messages you wrote{#if blank || (ready && summary && summary.selves.length > 0)}:
            the ones of
            <GuideValue value={() => listNames(summary!.selves)} />{/if}. A chat exported on its
        own, from its menu, leaves that out.
    </p>
    <p>
        A message can also be a photo, a video, a voice message or a sticker, which counts as a
        photo here. Left out of the export, it still has its line<Extras {summary} />. A deleted
        message has none: it is gone from the file, and nothing says there was one. Secret chats are
        missing too, since they never leave the two devices they are on. This guide sets aside the
        channels and the bots, where nobody is talking with you.
    </p>
    <p>
        Reactions are counted by emoji, under the message they are on{#if blank || (ready && summary && summary.reactions > 0)}:
            <GuideValue value={() => summary!.reactions.toLocaleString()} /> here, on <GuideValue
                value={() => percent(summary!.reacted / summary!.messages)}
            /> of the messages{/if}. The ones made for Telegram, which are pictures rather than
        emoji, are not in the count.
    </p>
</div>

<Reactions {reactions} />
