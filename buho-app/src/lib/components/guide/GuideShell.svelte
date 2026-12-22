<script lang="ts">
    import type { Snippet } from 'svelte';
    import { page } from '$app/state';
    import { moduleById } from '#lib/data/modules.ts';
    import {
        setGuideContext,
        type AnyGuide,
        type GuideStepEntry,
    } from '#lib/guide/guide.svelte.ts';
    import { guideHref, guidesOf } from '#lib/guide/guides.ts';
    import { SITE_URL, canonicalUrl } from '#lib/seo.ts';
    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from './GuideArticle.svelte';
    import GuideHero from './GuideHero.svelte';
    import GuidePeriodPicker from './GuidePeriodPicker.svelte';
    import GuideSourcePicker from './GuideSourcePicker.svelte';

    /**
     * What every guide is laid out in: its head for the search engines, the
     * title and the lede, the way to the other guides of the module, the period
     * the figures are read over, then the steps.
     */
    interface Props {
        guide: AnyGuide;
        steps: GuideStepEntry[];
        /** What the export is, in a few sentences: words, no paragraph of its own. */
        lede: Snippet;
        /** The last sentence of the lede. */
        invitation?: string;
        /** What the days count, after the number: "steps". */
        unit: { one: string; many: string };
        format?: (value: number) => string;
        /** More about them, in brackets after the unit. */
        detail?: Snippet;
        /** What the sample is, when that is what is read: "an invented watch". */
        sample?: string;
        children: Snippet;
    }

    let {
        guide,
        steps,
        lede: paragraph,
        invitation = "Let's explore what's in it.",
        unit,
        format,
        detail,
        sample,
        children,
    }: Props = $props();

    setGuideContext({
        get guide() {
            return guide;
        },
        get steps() {
            return steps;
        },
    });

    const { title, seoTitle, description, about, id, label } = $derived(guide.about);

    const articleLd = $derived({
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: title,
        description,
        url: canonicalUrl(page.url.pathname),
        about: { '@type': 'Thing', name: about },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    });

    const options = $derived(
        guidesOf(guide.module).map((other) => ({
            id: other.id,
            label: other.label,
            href: guideHref(guide.module, other.id) ?? '',
            count: guide.sources.find(({ source }) => source === other.id)?.rows,
        }))
    );
    /** The guides that read what is loaded, when this one cannot. */
    const elsewhere = $derived(
        guide.elsewhere.flatMap(({ source, label }) => {
            const href = guideHref(guide.module, source);
            return href ? [{ label, href }] : [];
        })
    );
</script>

<Seo title={seoTitle} {description} jsonLd={articleLd} />

{#snippet picker()}
    <GuideSourcePicker {options} current={id} label="Guides by source" />
{/snippet}

<GuideArticle contents={steps}>
    <GuideHero
        kicker="{moduleById(guide.module).label} guide"
        source={id}
        picker={options.length > 1 ? picker : undefined}
        {title}
    >
        {#snippet lede()}
            <p>
                {@render paragraph()}
                {#if guide.absent}
                    None of the {guide.rows} loaded comes from {label}, so the figures here stay
                    empty{#if elsewhere.length > 0}: yours are in the guide for {#each elsewhere as other, index (other.href)}{index ===
                            0
                                ? ''
                                : ' and '}<a href={other.href}>{other.label}</a>{/each}{:else}: the
                        Explorer draws them all{/if}.
                {/if}
                {invitation}
            </p>
        {/snippet}
        {#if !guide.absent}
            <GuidePeriodPicker
                period={guide.period}
                days={guide.history}
                {unit}
                {format}
                {detail}
                sample={guide.isSample ? sample : undefined}
                trackId="{guide.module}-guide"
            />
        {/if}
    </GuideHero>

    {@render children()}
</GuideArticle>
