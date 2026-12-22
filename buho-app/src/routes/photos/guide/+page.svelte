<script lang="ts">
    import { resolve } from '$app/paths';
    import { resolvePage } from '#lib/paths.ts';
    import Shuffle from '@lucide/svelte/icons/shuffle';
    import { dataStore } from '#lib/stores/dataStore.svelte.ts';
    import { photoPreviews } from '#lib/stores/photoPreviewsStore.svelte.ts';
    import { moduleGroup } from '#lib/navigation.ts';
    import { GuidePeriod } from '#lib/stores/guidePeriod.svelte.ts';
    import { SITE_URL } from '#lib/seo.ts';
    import { storedPhotos } from '#lib/photos/scores.ts';
    import type { PhotoScoreId } from '#lib/types/photos.ts';

    import Seo from '#lib/components/Seo.svelte';
    import GuideArticle from '#lib/components/guide/GuideArticle.svelte';
    import GuideHero from '#lib/components/guide/GuideHero.svelte';
    import GuidePeriodPicker from '#lib/components/guide/GuidePeriodPicker.svelte';
    import GuideStep from '#lib/components/guide/GuideStep.svelte';
    import GuideFigure from '#lib/components/guide/GuideFigure.svelte';
    import GuideValue from '#lib/components/guide/GuideValue.svelte';
    import JsonListing from '#lib/components/guide/JsonListing.svelte';
    import PhotoThumb from '#lib/components/photos/PhotoThumb.svelte';
    import OpenedMosaic from '#lib/components/photos/guide/OpenedMosaic.svelte';
    import FaceCardView from '#lib/components/photos/guide/FaceCard.svelte';
    import ScoreAxis from '#lib/components/photos/guide/ScoreAxis.svelte';
    import ScoreWall from '#lib/components/photos/guide/ScoreWall.svelte';

    import {
        getFaceCard,
        getFaceSummary,
        getOpened,
        getOverallLadder,
        getOverallSpread,
        getPhotoDays,
        getPhotoGuideSummary,
        getRandomPhotoUuid,
        getScoreSample,
        getScoresPresent,
        getStoredPhotoRow,
        getTopPhotoUuid,
        type FaceCard,
        type FaceSummary,
        type LadderPhoto,
        type OpenedCounts,
        type PhotoGuideSummary,
        type ScoreSpread,
        type ScoredPhoto,
        type StoredPhotoRow,
    } from '#lib/data/queries/photosGuideQueries.ts';
    import type { DayAmount } from '#lib/visualizations/guidePeriod.ts';
    import { EXAMPLE_PHOTO, assetListing, percent } from '#lib/visualizations/photosGuide.ts';

    /**
     * What the Photos app writes down about every picture and never shows,
     * read from the library's database, in three parts: one picture's row,
     * then, across the whole library, view counts and faces, then the scores.
     *
     * "The Photos app" or "the app" is the app; "pictures" and "photos" are
     * the pictures. The text holds for any library and is rendered on the
     * server. A value read from the reader's own library, and only such a
     * value, goes inside the sentences through `GuideValue`; before a library
     * is read, a placeholder holds its place. The invented example is not a
     * value. It shows and counts, and reads nothing into it.
     */

    const STEPS = [
        { id: 'photos-row', title: 'One picture' },
        { id: 'photos-seen', title: 'Views and faces' },
        { id: 'photos-scores', title: 'Scores' },
    ].map((step, index) => ({ ...step, number: index + 1 }));

    const step = (id: string) => STEPS.find((candidate) => candidate.id === id)!;

    const TITLE = 'Inside an Apple Photos library';
    const DESCRIPTION =
        'What the Apple Photos app stores about your pictures and never shows: a score for every picture, view counts, the faces it finds and its guesses about each person. Read from the Photos.sqlite database in your library.';

    const articleLd = {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: TITLE,
        description: DESCRIPTION,
        url: `${SITE_URL}/photos/guide`,
        about: { '@type': 'Thing', name: 'Apple Photos library database (Photos.sqlite)' },
        isPartOf: { '@type': 'WebSite', name: 'Buho', url: SITE_URL },
    };

    /** The scores the last step sorts by, in the order offered. */
    const WALL_SCORES: PhotoScoreId[] = [
        'pleasant_composition',
        'pleasant_lighting',
        'sharply_focused_subject',
        'well_timed_shot',
        'interesting_subject',
        'failure',
        'curation',
        'overall',
    ];

    /** The page that goes through one person's faces, once the module has one. */
    const facesPage = moduleGroup('photos').pages.find((page) => page.label === 'Faces');

    /* --- the library, once there is one ----------------------------------- */

    const hasData = $derived(dataStore.loaded.photos && !dataStore.isLoading);
    const stored = $derived(storedPhotos(dataStore.inventory));
    const previews = $derived(photoPreviews.available);

    /** The window the figures are read through, picked at the top. */
    const period = new GuidePeriod();

    let loaded = $state(false);
    let summary = $state<PhotoGuideSummary | null>(null);
    /** Pictures per day of the whole library, whatever the window. */
    let history = $state.raw<DayAmount[]>([]);
    let opened = $state.raw<OpenedCounts | null>(null);
    let faceSummary = $state<FaceSummary | null>(null);
    let face = $state.raw<FaceCard | null>(null);
    let spread = $state.raw<ScoreSpread | null>(null);
    let ladder = $state.raw<LadderPhoto[]>([]);
    let wallScores = $state.raw<PhotoScoreId[]>([]);
    let sample = $state.raw<ScoredPhoto[]>([]);
    let topUuid = $state<string | null>(null);

    // One pass over the tables the import has finished building, read again
    // when the number of stored pictures changes: another library, or one gone.
    let readFor: string | null = null;
    $effect(() => {
        const range = period.range;
        const wanted = `${stored}|${period.key}`;
        if (!hasData) {
            readFor = null;
            loaded = false;
            period.clear();
            return;
        }
        if (readFor === wanted) return;
        readFor = wanted;
        void (async () => {
            const present = await getScoresPresent(WALL_SCORES, range);
            const [s, o, fs, f, sp, l, w, t, h] = await Promise.all([
                getPhotoGuideSummary(range),
                getOpened(30, range),
                getFaceSummary(range),
                getFaceCard('top', range),
                getOverallSpread(40, range),
                getOverallLadder(12, range),
                getScoreSample(present, 100, range),
                getTopPhotoUuid(range),
                getPhotoDays(),
            ]);
            if (readFor !== wanted) return;
            [summary, opened, faceSummary, face] = [s, o, fs, f];
            [spread, ladder, sample, topUuid] = [sp, l, w, t];
            history = h.map((day) => ({ date: day.date, value: day.pictures }));
            wallScores = present;
            rowUuid = t;
            rowIsTop = true;
            loaded = true;
        })();
    });

    const ready = $derived(hasData && loaded);
    /** Nothing read yet: the figures in the sentences are placeholders. */
    const blank = $derived(!ready);
    const noun = (count: number | undefined, one: string, many: string) =>
        count === 1 ? one : many;
    const placeholder = $derived(
        hasData
            ? 'Reading your library…'
            : 'Drawn from your library, in this tab, once it is loaded.'
    );

    /** The pictures the figures are read from, in a sentence. */
    const picturesRead = $derived(period.range ? period.label : 'your library');
    /** Why a figure is empty: the library has none of it, or the window does not. */
    const missing = (why: string) => (period.range ? 'None in the period picked above.' : why);

    /* --- one picture ------------------------------------------------------- */

    let rowUuid = $state<string | null>(null);
    /** Whether the row shows the picture with the highest score, as it does at first. */
    let rowIsTop = $state(true);
    let storedRow = $state<StoredPhotoRow | null>(null);
    let rowFor: string | null = null;
    $effect(() => {
        const uuid = ready ? rowUuid : null;
        if (!uuid) {
            rowFor = null;
            storedRow = null;
            return;
        }
        if (uuid === rowFor) return;
        rowFor = uuid;
        void getStoredPhotoRow(uuid).then((row) => {
            if (rowFor === uuid) storedRow = row;
        });
    });

    const ownRow = $derived(ready && storedRow !== null);
    const rowLines = $derived(assetListing(ownRow && storedRow ? storedRow : EXAMPLE_PHOTO));

    async function anotherPicture() {
        const uuid = await getRandomPhotoUuid(period.range);
        if (uuid) {
            rowUuid = uuid;
            rowIsTop = uuid === topUuid;
        }
    }

    function topPicture() {
        rowUuid = topUuid;
        rowIsTop = true;
    }

    /* --- faces ------------------------------------------------------------- */

    let faceBusy = $state(false);
    async function anotherFace() {
        faceBusy = true;
        try {
            const next = await getFaceCard('random', period.range);
            if (next) face = next;
        } finally {
            faceBusy = false;
        }
    }

    /* --- wording ----------------------------------------------------------- */

    /** A stored time, worded: "14 July 2023, 18:42", on the clock where it was taken. */
    function formatMoment(stamp: string): string {
        const parsed = new Date(`${stamp.replace(' ', 'T')}Z`);
        if (Number.isNaN(parsed.getTime())) return stamp;
        return parsed.toLocaleString(undefined, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'UTC',
        });
    }

    const formatScore = (value: number) =>
        value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
</script>

<Seo title="{TITLE} — Buho" description={DESCRIPTION} jsonLd={articleLd} />

<GuideArticle contents={STEPS}>
    <GuideHero kicker="Photos guide" source="apple-photos" title={TITLE}>
        {#snippet lede()}
            <p>
                The Photos app keeps a database inside your library. For each picture it has when
                and where it was taken, and things the app never shows: a score for how good the
                picture looks, how many times it was viewed, the faces in it and a guess at each
                person's age.
                {#if ready && history.length === 0}
                    Yours has no pictures.
                {/if}
                Let's open that database and see what's in it.
            </p>
        {/snippet}
        {#if blank || history.length > 0}
            <GuidePeriodPicker
                {period}
                days={history}
                unit={{ one: 'picture', many: 'pictures' }}
                trackId="photos-guide"
            >
                {#snippet detail()}
                    <GuideValue value={blank ? null : (summary?.photos ?? 0).toLocaleString()} />
                    {noun(summary?.photos, 'photo', 'photos')} and <GuideValue
                        value={blank ? null : (summary?.videos ?? 0).toLocaleString()}
                    />
                    {noun(summary?.videos, 'video', 'videos')}
                {/snippet}
            </GuidePeriodPicker>
        {/if}
    </GuideHero>

    <GuideStep {...step('photos-row')}>
        <div class="guide-prose">
            <p>
                Your library looks like one file in the Finder, but it is a folder: the pictures at
                full size, small copies of them, and the database, a single file called
                <code>Photos.sqlite</code>. Each picture has a row in a table called
                <code>ZASSET</code>, and more rows about it in other tables. Apple named every table
                and column with a Z at the start, and has never documented them.
            </p>
            <p>
                {#if ownRow && rowIsTop}
                    Below is the picture with the highest overall score in {picturesRead}, and the
                    values the database has for it.
                {:else if ownRow}
                    Below is a picture from your library, and the values the database has for it.
                {:else}
                    Below is an invented picture, and the values the database would have for it.
                {/if}
            </p>
        </div>

        <div class="row-card">
            <div class="row-head">
                <div class="frame">
                    {#if ownRow && storedRow}
                        <PhotoThumb
                            uuid={storedRow.uuid}
                            size="large"
                            fit="contain"
                            label="No preview"
                        />
                    {:else}
                        <span class="invented">An invented picture</span>
                    {/if}
                </div>
                <div class="row-info">
                    {#if ownRow && storedRow}
                        <time
                            class="guide-value moment"
                            datetime={storedRow.timestamp.replace(' ', 'T')}
                        >
                            {formatMoment(storedRow.timestamp)}
                        </time>
                        <span>
                            {rowIsTop
                                ? `The highest overall score in ${picturesRead}`
                                : 'A picture picked at random'}
                        </span>
                    {:else}
                        <strong>14 July 2023, 18:42</strong>
                        <span>Invented, with values of the kind a real picture has</span>
                    {/if}
                    {#if ready}
                        <div class="row-buttons">
                            <button type="button" onclick={anotherPicture}>
                                <Shuffle size={14} strokeWidth={1.75} aria-hidden="true" />
                                Another picture
                            </button>
                            {#if !rowIsTop}
                                <button type="button" onclick={topPicture}>Highest score</button>
                            {/if}
                        </div>
                    {/if}
                </div>
            </div>
            <JsonListing
                lines={rowLines}
                syntax="sqlite"
                label={ownRow ? 'This picture, as the database stores it' : 'An example picture'}
            />
        </div>

        <div class="guide-prose">
            <p>
                Values marked Shown appear in the Photos app: the date, the place, the heart of a
                favourite. Values marked Hidden appear nowhere in the app, and the rest of this
                guide is about them. This guide reads the database, and the small copies when it
                shows a picture, never the pictures at full size.
            </p>
            {#if ready && !previews}
                <p>
                    Only the database was dropped here, so no picture can be shown. Drop the whole
                    library to see them.
                </p>
            {/if}
        </div>
    </GuideStep>

    <GuideStep {...step('photos-seen')}>
        <div class="guide-prose">
            <p>
                Some of the hidden values are counts. The app counts how many times each picture was
                viewed, in a column called
                <code>ZVIEWCOUNT</code>, and shows the count nowhere{#if blank || (opened && opened.counted > 0 && opened.top.length > 0)}:
                    <GuideValue value={blank ? null : percent(opened!.never / opened!.counted)} /> of
                    your pictures have a count of 0, and the highest is
                    <GuideValue
                        value={blank ? null : opened!.top[0].views.toLocaleString()}
                    />{/if}.
            </p>
        </div>

        <GuideFigure
            caption="The 30 pictures with the highest view counts. Click one to see it larger."
            ready={ready && (opened?.top.length ?? 0) > 0}
            placeholder={ready ? missing('This library keeps no view counts.') : placeholder}
            placeholderHeight={420}
            bare
        >
            <OpenedMosaic photos={opened?.top ?? []} />
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The app also looks for faces in every picture. Each face it finds has a row in a
                table called <code>ZDETECTEDFACE</code>, with its position in the picture, and the
                faces that look alike are grouped as one person, named or not{#if blank || faceSummary}:
                    <GuideValue value={blank ? null : faceSummary!.faces.toLocaleString()} />
                    {noun(faceSummary?.faces, 'face', 'faces')} in
                    <GuideValue value={blank ? null : faceSummary!.pictures.toLocaleString()} />
                    {noun(faceSummary?.pictures, 'picture', 'pictures')} here, grouped into
                    <GuideValue value={blank ? null : faceSummary!.people.toLocaleString()} />
                    {noun(faceSummary?.people, 'person', 'people')},
                    <GuideValue value={blank ? null : faceSummary!.named.toLocaleString()} /> of them
                    with a name{/if}.
            </p>
            <p>
                For most faces, the app also stores guesses about the person: an age group, a
                gender, a smile, glasses, a beard, a skin tone. None of these guesses appears in the
                app. Here is one face and its row.
            </p>
        </div>

        <GuideFigure
            caption="The face is cut out of the picture it was found in. Codes the app gave are on the left of each line; the words, where known, are on the right."
            ready={ready && face !== null}
            placeholder={ready ? missing('The app found no faces in this library.') : placeholder}
            placeholderHeight={320}
        >
            {#if face}
                <FaceCardView {face} onAnother={anotherFace} busy={faceBusy} />
            {/if}
        </GuideFigure>

        {#if ready && facesPage}
            <div class="guide-links">
                <a class="guide-link" href={resolvePage(facesPage.href)}>
                    Go through one person's faces, and the guesses about each, on the Faces page
                </a>
            </div>
        {/if}
    </GuideStep>

    <GuideStep {...step('photos-scores')}>
        <div class="guide-prose">
            <p>
                Every picture has an overall score from 0 to 1, stored as
                <code>
                    ZOVERALLAESTHETICSCORE
                </code>{#if blank || (spread && spread.scored > 0 && spread.median !== null)}:
                    <GuideValue value={blank ? null : spread!.scored.toLocaleString()} />
                    {noun(spread?.scored, 'picture has', 'pictures have')} one here, half of them below
                    <GuideValue value={blank ? null : formatScore(spread!.median!)} />{/if}. It is
                how good the picture looks, as the app judges it, and the app never shows it.
            </p>
        </div>

        <GuideFigure
            caption="Top: how many pictures got each score. Bottom: pictures at even steps from the lowest score to the highest. Point at a picture to mark its score on the chart, click it to see it larger."
            ready={ready && spread !== null && spread.scored > 0}
            placeholder={ready
                ? missing('No picture in this library has this score.')
                : placeholder}
            placeholderHeight={330}
        >
            {#if spread}
                <ScoreAxis {spread} {ladder} />
            {/if}
        </GuideFigure>

        <div class="guide-prose">
            <p>
                The overall score is not the only one. About twenty others are in a table called
                <code>ZCOMPUTEDASSETATTRIBUTES</code>, each for one quality: composition, lighting,
                a sharp subject, a well-timed shot, and one for failure… Most go from −1 to 1. Pick
                one to sort up to a hundred of your photos by it.
            </p>
        </div>

        <GuideFigure
            caption="Up to a hundred of your photos across the years, sorted by the score picked, highest first, left to right, then down. The coloured strip under each photo is its year; photos without that score come last, faded. Click a photo to see all its scores."
            ready={ready && sample.length > 0 && wallScores.length > 0}
            placeholder={ready ? missing('This library has none of these scores.') : placeholder}
            placeholderHeight={560}
            bare
        >
            <ScoreWall {sample} scores={wallScores} />
        </GuideFigure>

        <div class="guide-links">
            <a class="guide-cta" href={resolve('/photos/explore')}>Open the Explorer</a>
            <a class="guide-link" href={resolve('/photos/scores')}>Compare two scores</a>
        </div>
    </GuideStep>
</GuideArticle>

<style>
    .row-card {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .row-head {
        display: flex;
        align-items: center;
        gap: 1rem;
    }

    .frame {
        flex: none;
        width: 9rem;
        height: 9rem;
        border-radius: var(--radius-lg);
        overflow: hidden;
    }

    .row-info {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.35rem;
        font-size: var(--text-small);
        color: hsl(var(--muted-foreground));
    }

    .row-info strong {
        font-size: var(--text-body);
        color: hsl(var(--foreground));
    }

    .row-info .moment {
        font-size: var(--text-body);
    }

    .invented {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100%;
        border: 1px dashed hsl(var(--border-strong));
        border-radius: var(--radius-lg);
        background: var(--module-soft);
        font-size: var(--text-small);
        color: var(--module-accent);
    }

    .row-buttons {
        display: flex;
        margin-top: 0.25rem;
        flex-wrap: wrap;
        gap: 0.4rem;
    }

    .row-buttons button {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.3rem 0.75rem;
        border: 1px solid hsl(var(--border-strong));
        border-radius: var(--radius-pill);
        background: hsl(var(--background));
        font-size: var(--text-small);
        color: hsl(var(--foreground));
        cursor: pointer;
    }

    .row-buttons button:hover {
        border-color: var(--module-accent);
    }
</style>
