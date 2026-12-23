<script lang="ts">
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import type { ChatsSummary } from '#lib/data/queries/messagesGuideQueries.ts';
    import { getGuideContext } from '#lib/guide/guide.svelte.ts';
    import { chatListing, listNames } from '#lib/visualizations/messagesGuide.ts';

    /** WhatsApp's file: a line of text per message, and what it leaves out. */
    let { summary }: { summary: ChatsSummary | undefined } = $props();

    const { guide } = $derived(getGuideContext());
    const { blank, ready } = $derived(guide);
    const count = (kind: string) => summary?.kinds[kind] ?? 0;
</script>

<div class="guide-prose">
    <p>
        Each chat is exported on its own, as a text file with one line per message: the date and the
        time, the sender’s name as your phone shows it, then the text.
    </p>
</div>

<JsonListing lines={chatListing} label="A few minutes of a chat" />

<div class="guide-prose">
    <p>
        That is all there is: no reactions, no read receipts, no time zone, and no way to tell which
        name is yours. In this guide, the name found in the most chats is taken as yours{#if blank || (ready && summary && summary.selves.length > 0)}:
            <GuideValue value={() => listNames(summary!.selves)} />{/if}. If that is somebody else,
        <em>Add more</em>, at the top of the page, is also where you say who you are. Without the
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
