<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import type { ChatsSummary, ReactionCount } from '#lib/data/queries/messagesGuideQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { listNames, metaListing } from '#lib/visualizations/messagesGuide.ts';
    import { percent } from '#lib/utils/format.ts';
    import Extras from './Extras.svelte';
    import Reactions from './Reactions.svelte';

    /** Meta's folders, Messenger's and Instagram's: a JSON object per message. */
    interface Props {
        source: 'messenger' | 'instagram';
        summary: ChatsSummary | undefined;
        reactions: ReactionCount[];
    }

    let { source, summary, reactions }: Props = $props();

    const { guide } = $derived(getGuideContext());
    const { blank, ready } = $derived(guide);
</script>

<div class="guide-prose">
    <p>
        {#if source === 'messenger'}In “Download your information”, asked for in JSON, each{:else}Each{/if}
        chat is a folder in <code>messages/inbox</code>, its messages in a file named
        <code>message_1.json</code>, then <code>message_2.json</code> and on when there are many. Message
        requests and archived chats have folders of their own, beside the inbox. A message looks like
        this:
    </p>
</div>

<JsonListing lines={metaListing} label="A message of a chat file" />

<div class="guide-prose">
    <p>
        Accents and emoji come out garbled, é as Ã©, an old bug of Meta’s export: the bytes are
        right but labelled with the wrong encoding, so the text can be put back as it was. Each chat
        also lists its participants, you among them, without saying which one is you. In this guide,
        the name found in the most chats is taken as yours{#if blank || (ready && summary && summary.selves.length > 0)}:
            <GuideValue value={() => listNames(summary!.selves)} />{/if}.
    </p>
    <p>
        A message can also be a photo, a video, a voice message or a link, the file itself in the
        chat’s folder<Extras {summary} />. A message its sender unsent stays in the file, marked
        <code>
            is_unsent
        </code>{#if blank || (ready && summary && summary.unsent > 0)}&nbsp;(<GuideValue
                value={() => summary!.unsent.toLocaleString()}
            /> here){/if}. And every reaction is there, with who gave it{#if blank || (ready && summary && summary.reactions > 0)}:
            <GuideValue value={() => summary!.reactions.toLocaleString()} /> here, on <GuideValue
                value={() => percent(summary!.reacted / summary!.messages)}
            /> of the messages{/if}.
    </p>
</div>

<Reactions {reactions} />
