<script lang="ts">
    import { onMount, type Snippet } from 'svelte';
    import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
    import type { CatalogSource, ExportLink } from '#lib/data/sources/catalog.ts';
    import { trackEvent } from '#lib/analytics.ts';

    /**
     * How to get one export, in the stages it goes through: get it out of the
     * service, wait for it unless it is already on the disk, drop it into Buho.
     *
     * Shared by the import dialog, onboarding and the per-source page under
     * /sources, which would otherwise render every guide three times and drift.
     * Whichever one you are looking at, the words come from `catalog.ts`.
     *
     * The stages are headings because they are what a reader is looking for:
     * what to click, how long it takes, where the file goes. Each block sits in
     * the stage it is about, the drop advice beside the drop, and a stage
     * carries one aside at most. A setting is a step like any other, written
     * where it is set.
     *
     * The destination is a small filled button, "Open Strava": it is the one
     * thing to do on arrival, and the arrow says it leaves Buho.
     */
    interface Props {
        source: CatalogSource;
        /** Whether to open with the export's intro; the source page states it under its title. */
        intro?: boolean;
        /** The level of the stage headings, under whatever heading the surface has. */
        headingLevel?: 2 | 3;
        /** The place the file goes, on a surface that holds one: stage three is then "here". */
        drop?: Snippet;
    }

    let { source, intro = true, headingLevel = 3, drop }: Props = $props();

    const guide = $derived(source.guide);
    const heading = $derived(`h${headingLevel}`);

    /** For the one guide whose steps differ by device — see SourceGuide.platforms. */
    let platform = $state<string>('android');

    const platformSteps = $derived.by(() => {
        const platforms = guide.platforms;
        if (!platforms?.length) return [];
        return (platforms.find((p) => p.id === platform) ?? platforms[0]).steps;
    });

    /**
     * The click that leaves Buho, on its way to the provider's export page.
     *
     * The last thing we can see of an import that has not happened yet: the page
     * context says where the guide was read (a module's import dialog, /sources,
     * onboarding), `service` says which export was asked for, and `link` tells
     * the main destination from the second download a few services split across.
     */
    function trackExit(link: 'export' | 'extra') {
        trackEvent('export-open', { service: source.id, link });
    }

    /**
     * A guide put in front of someone, the step before `export-open`: the same
     * `service`, and the same page context for where it was read. Again each
     * time the dialog switches to another export's guide.
     */
    $effect(() => {
        trackEvent('howto-open', { service: source.id });
    });

    /**
     * Whether a link into an iPhone app leads anywhere. Settled once mounted:
     * the page is prerendered, on a machine that is no phone at all.
     */
    let onIphone = $state(false);
    onMount(() => {
        onIphone = /iPhone/.test(navigator.userAgent);
    });
</script>

{#snippet go(link: ExportLink, which: 'export' | 'extra')}
    <!-- An app opens beside the page, so it needs no tab of its own: Safari would
         leave an empty one behind. -->
    <a
        class="go"
        href={link.href}
        target={link.iphoneApp ? undefined : '_blank'}
        rel="noreferrer"
        onclick={() => trackExit(which)}
    >
        {link.label}
        <ArrowUpRight size={15} strokeWidth={2.25} aria-hidden="true" />
    </a>
{/snippet}

{#snippet stepList(steps: string[])}
    <ol class="steps">
        {#each steps as instruction, index (index)}
            <li>
                <!-- eslint-disable-next-line svelte/no-at-html-tags -- static catalog content, never user data -->
                <span>{@html instruction}</span>
            </li>
        {/each}
    </ol>
{/snippet}

{#snippet note(html: string)}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- static catalog content, never user data -->
    <p class="note-line">{@html html}</p>
{/snippet}

<div class="howto">
    {#if intro}
        <p class="intro">{guide.intro}</p>
    {/if}

    {#if guide.background}
        <section class="background">
            <svelte:element this={heading} class="background-title">
                {guide.background.title}
            </svelte:element>
            <ul>
                {#each guide.background.points as point, index (index)}
                    <!-- eslint-disable-next-line svelte/no-at-html-tags -- static catalog content, never user data -->
                    <li><span>{@html point}</span></li>
                {/each}
            </ul>
        </section>
    {/if}

    <ol class="stages">
        <li class="stage">
            <span class="stage-num">1</span>
            <div class="stage-main">
                <svelte:element this={heading} class="stage-title">{guide.get}</svelte:element>
                <div class="stage-body">
                    {#if guide.platforms}
                        <div class="tabs" role="tablist" aria-label="Phone platform">
                            {#each guide.platforms as tab (tab.id)}
                                <button
                                    role="tab"
                                    aria-selected={platform === tab.id}
                                    class:selected={platform === tab.id}
                                    onclick={() => (platform = tab.id)}
                                >
                                    {tab.label}
                                </button>
                            {/each}
                        </div>
                        {@render stepList(platformSteps)}
                    {:else if guide.downloads}
                        <div class="downloads">
                            {#each guide.downloads as download, index (download.link.href)}
                                <div class="download">
                                    <p class="download-tag">
                                        Download {index + 1} of {guide.downloads.length}
                                    </p>
                                    <p class="download-title">{download.title}</p>
                                    <!-- eslint-disable-next-line svelte/no-at-html-tags -- static catalog content, never user data -->
                                    <p class="download-body">{@html download.body}</p>
                                    {@render go(download.link, index === 0 ? 'export' : 'extra')}
                                    {@render stepList(download.steps)}
                                </div>
                            {/each}
                        </div>
                    {:else}
                        {#if source.link && (onIphone || !source.link.iphoneApp)}
                            {@render go(source.link, 'export')}
                        {/if}
                        {@render stepList(guide.steps)}
                    {/if}

                    {#if guide.warning}
                        {@render note(guide.warning)}
                    {/if}
                </div>
            </div>
        </li>

        {#if guide.wait}
            <li class="stage">
                <span class="stage-num">2</span>
                <div class="stage-main">
                    <svelte:element this={heading} class="stage-title">
                        {guide.wait.title}
                    </svelte:element>
                    {#if guide.wait.body}
                        <div class="stage-body">
                            <!-- eslint-disable-next-line svelte/no-at-html-tags -- static catalog content, never user data -->
                            <p>{@html guide.wait.body}</p>
                        </div>
                    {/if}
                </div>
            </li>
        {/if}

        <li class="stage">
            <span class="stage-num">{guide.wait ? 3 : 2}</span>
            <div class="stage-main">
                <svelte:element this={heading} class="stage-title">
                    {drop ? 'Drop it here' : 'Drop it into Buho'}
                </svelte:element>
                <div class="stage-body">
                    {#if drop}
                        {@render drop()}
                    {:else}
                        <p>Drop the file as you received it. Buho recognises the export.</p>
                    {/if}
                    {#if guide.dropNote}
                        {@render note(guide.dropNote)}
                    {/if}
                </div>
            </div>
        </li>
    </ol>
</div>

<style>
    .howto {
        font-size: var(--text-body);
        line-height: 1.6;
    }

    .intro {
        margin: 0 0 1.25rem;
        color: hsl(var(--muted-foreground));
    }

    /* Context, not a stage: set apart on a quiet ground, before the numbers
       start. */
    .background {
        margin: 0 0 2rem;
        padding: 0.9rem 1.05rem;
        border-radius: var(--radius-md);
        background: hsl(var(--secondary) / 0.55);
    }

    .background-title {
        margin: 0 0 0.5rem;
        font-size: var(--text-body);
        font-weight: 700;
    }

    .background ul {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .background li {
        display: grid;
        grid-template-columns: 0.9rem minmax(0, 1fr);
        line-height: 1.55;
    }

    .background li::before {
        content: '–';
        color: hsl(var(--muted-foreground));
    }

    /* ---- the three stages --------------------------------------------- */

    .stages {
        list-style: none;
        margin: 0;
        padding: 0;
    }

    /* Number in the gutter, a rule running down from it to the next one: the
       order is the information, so it is drawn rather than only numbered. */
    .stage {
        position: relative;
        display: grid;
        grid-template-columns: 2rem minmax(0, 1fr);
        column-gap: 1rem;
        padding-bottom: 2rem;
    }

    .stage:last-child {
        padding-bottom: 0;
    }

    .stage:not(:last-child)::before {
        content: '';
        position: absolute;
        left: calc(1rem - 0.5px);
        top: 2.25rem;
        bottom: 0.25rem;
        width: 1px;
        background: hsl(var(--border));
    }

    /* `--module-accent` is neutral ink on the source page and onboarding, and
       the module's colour in the import dialog, which opens from inside a
       module and wears it. */
    .stage-num {
        display: grid;
        place-items: center;
        width: 2rem;
        height: 2rem;
        border-radius: 50%;
        border: 1.5px solid var(--module-accent);
        color: var(--module-accent);
        font-family: var(--font-mono);
        font-size: var(--text-small);
        font-weight: 600;
    }

    .stage-main {
        min-width: 0;
    }

    .stage-title {
        margin: 0.2rem 0 0.75rem;
        font-size: var(--text-subheading);
        font-weight: 700;
        letter-spacing: -0.01em;
        line-height: 1.35;
    }

    .stage-body {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.9rem;
    }

    .stage-body > :global(*) {
        max-width: 100%;
    }

    .stage-body p {
        margin: 0;
    }

    /* ---- stage one ------------------------------------------------------ */

    .go {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        padding: 0.35rem 0.7rem 0.35rem 0.85rem;
        border-radius: var(--radius-pill);
        background: hsl(var(--foreground));
        color: hsl(var(--background));
        font-size: var(--text-small);
        font-weight: 600;
        line-height: 1.4;
        text-decoration: none;
        transition: opacity 0.15s;
    }

    .go:hover {
        opacity: 0.88;
    }

    .tabs {
        display: inline-flex;
        padding: 0.125rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        background: hsl(var(--secondary) / 0.4);
        font-size: var(--text-small);
    }

    .tabs button {
        border-radius: var(--radius-pill);
        padding: 0.25rem 0.75rem;
        cursor: pointer;
        transition: background-color 0.15s;
    }

    .tabs button.selected {
        background: hsl(var(--background));
        color: hsl(var(--foreground));
        font-weight: 600;
    }

    /* Lettered, so they never read as a fourth and fifth stage. */
    .steps {
        counter-reset: step;
        margin: 0;
        padding: 0;
        list-style: none;
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
    }

    .steps li {
        counter-increment: step;
        display: grid;
        grid-template-columns: 1.35rem minmax(0, 1fr);
        align-items: baseline;
        gap: 0.3rem;
    }

    .steps li::before {
        content: counter(step, lower-alpha) '.';
        font-family: var(--font-mono);
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .steps :global(kbd) {
        padding: 0.1rem 0.35rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-sm);
        font-family: inherit;
        font-size: 0.9em;
        white-space: nowrap;
    }

    .download-tag {
        margin: 0;
        font-size: var(--text-label);
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: hsl(var(--muted-foreground));
    }

    /* Side by side where there is room: the two downloads are equals, asked
       for in parallel, not a main one and an afterthought. */
    .downloads {
        width: 100%;
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
        gap: 0.75rem;
    }

    .download {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.6rem;
        min-width: 0;
        padding: 0.9rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-md);
    }

    .download > :global(*) {
        max-width: 100%;
    }

    .download p {
        margin: 0;
    }

    .download-title {
        font-weight: 700;
        margin-top: -0.35rem !important;
    }

    .download-body {
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    /* ---- notes ---------------------------------------------------------- */

    /* The one aside a stage may carry, in the one aside style. */
    .note-line {
        margin: 0;
        padding-left: 0.75rem;
        border-left: 2px solid hsl(var(--border-strong));
        color: hsl(var(--muted-foreground));
    }
</style>
