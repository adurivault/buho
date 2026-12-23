<script lang="ts">
    import { goto } from '$app/navigation';
    import { resolve } from '$app/paths';
    import CirclePlay from '@lucide/svelte/icons/circle-play';
    import DropZone from '#lib/components/DropZone.svelte';
    import Icon from '#lib/components/Icon.svelte';
    import ImportStatus from '#lib/components/ImportStatus.svelte';
    import Seo from '#lib/components/Seo.svelte';
    import Shot from '#lib/components/Shot.svelte';
    import { moduleById, type ModuleId } from '#lib/data/modules.ts';
    import { guideAbout, guideHref } from '#lib/guide/guides.ts';
    import { moduleEntry } from '#lib/navigation.ts';
    import { resolvePage } from '#lib/paths.ts';
    import { SITE_URL } from '#lib/seo.ts';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { deviceStore } from '#lib/stores/deviceStore.svelte.ts';
    import { viewerSource } from '#lib/viewer/viewers.ts';
    import type { PageProps } from './$types';

    /**
     * Where to open one export, for someone who already has it: the drop zone
     * first, then what comes up, then the questions asked before dropping a
     * file on an unknown page.
     *
     * How to get the export and what is written in it are other pages' to say
     * (`/sources/[source]` and the guides), one link away.
     */
    let { data }: PageProps = $props();

    const viewer = $derived(data.viewer);
    const source = $derived(viewerSource(viewer));

    /** The modules of this export, each once: two parts can show the same one. */
    const modules = $derived([...new Set(viewer.parts.map((part) => part.module))]);
    /** Those that hold something, the visitor's or the sample's. */
    const open = $derived(modules.filter((module) => dataStore.loaded[module]));

    /** The way into a module is under the last part that shows it. */
    const leadsOut = (index: number) =>
        !viewer.parts.slice(index + 1).some(({ module }) => module === viewer.parts[index].module);

    /** Where a module that holds data opens: its Explorer, or its guide on a phone. */
    const entry = (module: ModuleId) =>
        resolvePage(moduleEntry(module, true, !deviceStore.showcase));

    let building = $state(false);

    async function loadSample() {
        const { demo } = viewer;
        if (!demo) return;
        building = true;
        try {
            const { loadDemo } = await import('#lib/demo/load.ts');
            await loadDemo(demo.module);
            // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved by `entry`
            if (dataStore.loaded[demo.module]) await goto(entry(demo.module));
        } finally {
            building = false;
        }
    }

    const viewerLd = $derived({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        name: viewer.title,
        description: viewer.description,
        url: `${SITE_URL}/viewer/${viewer.id}`,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any modern web browser',
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
        featureList: viewer.parts.map((part) => part.title),
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    });
</script>

<Seo title={viewer.seoTitle} description={viewer.description} jsonLd={viewerLd} />

<ImportStatus />

<div class="page">
    <header class="intro">
        <h1>
            <Icon name={source.icon} size={28} />
            {viewer.title}
        </h1>
        <p class="lede">{viewer.lede}</p>

        <DropZone
            surface="viewer"
            expected={viewer.id}
            title={viewer.drop.title}
            pickTitle={viewer.drop.pickTitle}
            hint={viewer.drop.hint}
        />

        <p class="under">
            Read in your browser, never uploaded.
            <a href={resolve('/sources/[source]', { source: viewer.id })}>
                No export yet? How to get it
            </a>
        </p>

        {#if open.length > 0}
            <p class="open">
                Ready to open:
                {#each open as module, index (module)}{index === 0 ? '' : ', '}<a
                        href={entry(module)}
                    >
                        {moduleById(module).label}
                    </a>{/each}
            </p>
        {:else if viewer.demo}
            <button class="demo" type="button" onclick={loadSample} disabled={building}>
                <CirclePlay size={18} strokeWidth={1.75} aria-hidden="true" />
                {building ? 'Building the sample…' : viewer.demo.label}
            </button>
        {/if}
    </header>

    <div class="parts">
        {#each viewer.parts as part, index (part.title)}
            {@const guide = guideHref(part.module, viewer.id)}
            <section class="part" data-module={part.module} aria-labelledby="part-{index}">
                <div class="words">
                    <h2 id="part-{index}">
                        <span class="module-glyph">
                            <Icon name={moduleById(part.module).icon} size={18} />
                        </span>
                        {part.title}
                    </h2>
                    <p>{part.body}</p>
                    {#if !leadsOut(index)}
                        <!-- The next part has it. -->
                    {:else if dataStore.loaded[part.module]}
                        <a href={entry(part.module)}>Open {moduleById(part.module).label} →</a>
                    {:else if guide}
                        <a href={guide}>{guideAbout(part.module, viewer.id).title} →</a>
                    {/if}
                </div>
                <figure>
                    <div class="picture"><Shot shot={part.shot} alt={part.alt} /></div>
                    <figcaption>{part.caption}</figcaption>
                </figure>
            </section>
        {/each}
    </div>

    <section class="questions" aria-labelledby="questions">
        <h2 id="questions">Before you drop it</h2>
        <div class="answers">
            {#each viewer.questions as { question, answer, link } (question)}
                <article>
                    <h3>{question}</h3>
                    <p>
                        {answer}
                        {#if link}
                            <a href="{resolvePage(link.href)}{link.hash ? `#${link.hash}` : ''}">
                                {link.label}
                            </a>
                        {/if}
                    </p>
                </article>
            {/each}
        </div>
    </section>

    <footer>
        <a href={resolve('sources')}>Every other export Buho reads →</a>
    </footer>
</div>

<style>
    /* The type roles of /sources/[source], on a wider column: the pictures
       sit beside the words. */
    .page {
        max-width: 64rem;
        margin: 0 auto;
        padding: 2.5rem 1.5rem 5rem;
        font-size: var(--text-body);
    }

    .intro {
        max-width: 42rem;
    }

    h1 {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        margin: 0 0 0.5rem;
        font-size: var(--text-title);
        letter-spacing: -0.015em;
    }

    .lede {
        margin: 0 0 1.5rem;
        font-size: var(--text-lede);
        line-height: 1.6;
    }

    .under {
        margin: 0.75rem 0 0;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .under a {
        margin-left: 0.35rem;
    }

    .open {
        margin: 1.25rem 0 0;
        font-weight: 600;
    }

    a {
        color: hsl(var(--foreground));
        text-decoration: underline;
        text-underline-offset: 3px;
        text-decoration-thickness: 1px;
        text-decoration-color: hsl(var(--border-strong));
    }

    a:hover {
        text-decoration-color: currentColor;
    }

    .demo {
        display: inline-flex;
        align-items: center;
        gap: 0.55rem;
        margin-top: 1.25rem;
        padding: 0.5rem 1rem 0.5rem 0.65rem;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-pill);
        background: hsl(var(--card));
        font-weight: 550;
        color: hsl(var(--foreground));
        cursor: pointer;
        transition: border-color 0.15s;
    }

    .demo:hover:not(:disabled) {
        border-color: hsl(var(--foreground) / 0.45);
    }

    .demo:disabled {
        opacity: 0.6;
        cursor: default;
    }

    /* ---- what comes up --------------------------------------------------- */

    .parts {
        display: grid;
        gap: 3rem;
        margin-top: 3.5rem;
    }

    .part {
        display: grid;
        grid-template-columns: minmax(0, 20rem) minmax(0, 1fr);
        gap: 2.5rem;
        align-items: center;
    }

    h2 {
        margin: 0 0 0.5rem;
        font-size: var(--text-subheading);
    }

    .part h2 {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }

    .module-glyph {
        display: inline-flex;
        color: var(--module-accent);
    }

    .words p {
        margin: 0 0 0.75rem;
        line-height: 1.65;
        color: hsl(var(--muted-foreground));
    }

    .words a {
        font-weight: 600;
    }

    figure {
        margin: 0;
        min-width: 0;
    }

    .picture {
        aspect-ratio: 16 / 9;
        overflow: hidden;
        border: 1px solid hsl(var(--border));
        border-radius: var(--radius-lg);
    }

    figcaption {
        margin-top: 0.4rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    /* ---- questions ------------------------------------------------------- */

    .questions {
        margin-top: 3.5rem;
        padding-top: 2rem;
        border-top: 1px solid hsl(var(--border));
    }

    .answers {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 1.5rem 2.5rem;
        margin-top: 1.25rem;
    }

    h3 {
        margin: 0 0 0.3rem;
        font-size: var(--text-body);
        font-weight: 600;
        color: hsl(var(--heading));
    }

    .answers p {
        margin: 0;
        line-height: 1.65;
        color: hsl(var(--muted-foreground));
    }

    footer {
        margin-top: 3rem;
        padding-top: 1.25rem;
        border-top: 1px solid hsl(var(--border));
        font-size: var(--text-small);
    }

    @media (max-width: 767px) {
        .page {
            padding: 1.5rem 1rem 5rem;
        }

        h1 {
            font-size: var(--text-figure);
        }

        .part {
            grid-template-columns: 1fr;
            gap: 1rem;
        }

        .answers {
            grid-template-columns: 1fr;
        }
    }
</style>
